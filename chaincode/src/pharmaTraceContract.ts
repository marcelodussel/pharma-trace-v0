/*
 * SPDX-License-Identifier: Apache-2.0
 */
// Deterministic JSON.stringify()
import {Context, Contract, Info, Returns, Transaction} from 'fabric-contract-api';
import {Batch, HistoryQueryResult} from './batch';
import { MANUFACTURER_MSP, requireNonEmptyStringAndTrim, requireValidBatchStatus, requireValidDate, getTransientProperties, sha256, marshal } from './utils';
import type { BatchPrivateDetails, BatchStatus } from './utils';

@Info({title: 'PharmaTrace', description: 'Smart contract for tracking pharmaceutical batches'})
export class PharmaTraceContract extends Contract {

    // RegisterBatch issues a new batch to the world state with given details.
    @Transaction()
    public async RegisterBatch(ctx: Context, batchID: string, productName: string, expirationDate: string): Promise<void> {

        batchID = requireNonEmptyStringAndTrim(batchID, 'Batch ID');
        productName = requireNonEmptyStringAndTrim(productName, 'Product Name');
        expirationDate = requireValidDate(expirationDate, 'Expiration Date');

        const exists = await this.BatchExists(ctx, batchID);
        if (exists) {
            throw new Error(`The batch ${batchID} already exists`);
        }

        const callerMSPID = ctx.clientIdentity.getMSPID();

        if(callerMSPID !== MANUFACTURER_MSP) {
            throw new Error('Only Manufacturer can register a batch');
        }

        const txTimestamp = ctx.stub.getTxTimestamp();

        const seconds = txTimestamp.seconds;
        const secondsNumber =
            typeof seconds === 'number' ? seconds : seconds.low;
        const createdAt = new Date(secondsNumber * 1000 + txTimestamp.nanos / 1e6).toISOString();

        const batch = {
            docType: 'batch',
            BatchID: batchID,
            ProductName: productName,
            ExpirationDate: expirationDate,
            ManufacturerID: MANUFACTURER_MSP,
            CustodianID: MANUFACTURER_MSP,
            CreatedAt: createdAt,
            Status: 'REGISTERED' as BatchStatus,
        };
        // we insert data in alphabetic order using 'json-stringify-deterministic' and 'sort-keys-recursive'
        await ctx.stub.putState(batchID, marshal(batch));
    }

    // GetBatch returns the batch stored in the world state with given id.
    @Transaction(false)
    public async GetBatch(ctx: Context, batchID: string): Promise<string> {
        batchID = requireNonEmptyStringAndTrim(batchID, 'Batch ID');
        const batchJSON = await ctx.stub.getState(batchID); // get the batch from chaincode state
        if (batchJSON.length === 0) {
            throw new Error(`The batch ${batchID} does not exist`);
        }
        return batchJSON.toString();
    }

    // TransferCustody updates an existing batch in the world state with provided parameters.
    @Transaction()
    public async TransferCustody(ctx: Context, batchID: string, newCustodianID: string, newStatus: BatchStatus): Promise<void> {

        batchID = requireNonEmptyStringAndTrim(batchID, 'Batch ID');
        newCustodianID = requireNonEmptyStringAndTrim(newCustodianID, 'New custodian ID');
        newStatus = requireValidBatchStatus(newStatus);
        
        const callerMSPID = ctx.clientIdentity.getMSPID();
        const peerMSPID = ctx.stub.getMspID();

        if (callerMSPID !== peerMSPID) {
            throw new Error('The client identity does not match the peer identity');
        }

        const batchString = await this.GetBatch(ctx, batchID);
        const batch = JSON.parse(batchString) as Batch;

        if (callerMSPID !== batch.CustodianID) {
            throw new Error('Only the current custodian can transfer custody');
        }

        if (callerMSPID === newCustodianID) {
            throw new Error('The current custodian cannot transfer custody to themselves');
        }

        if (batch.Status === 'RECALLED' || batch.Status === 'DISPENSED') {
            throw new Error(`Cannot transfer custody of a ${batch.Status} batch`);
        }

        const transientMap = ctx.stub.getTransient();
        const privateDetailsJSON = getTransientProperties(transientMap);

        if (privateDetailsJSON.batchID !== batchID) {
            throw new Error(`batchID in private details ${privateDetailsJSON.batchID} does not match the batchID in the public details ${batchID}`);
        }

        const transientHash = sha256(marshal(privateDetailsJSON));

        const receiverHash = await ctx.stub.getPrivateDataHash(
            newCustodianID + 'PrivateCollection',
            privateDetailsJSON.batchID,
        );

        if (receiverHash.length === 0) {
            throw new Error(`receiver ${newCustodianID} has not agreed to receive the batch ${privateDetailsJSON.batchID}`);
        }

        if (Buffer.from(receiverHash).toString('hex') !== transientHash.toString('hex')) {
            throw new Error(`receiver ${newCustodianID} and caller ${callerMSPID} have not agreed to the same price for the batch ${privateDetailsJSON.batchID}`);
        }

        batch.CustodianID = newCustodianID;
        batch.Status = newStatus;
        // we insert data in alphabetic order using 'json-stringify-deterministic' and 'sort-keys-recursive'
        return ctx.stub.putState(batchID, marshal(batch));
    }

    // BatchExists returns true when batch with given ID exists in world state.
    @Transaction(false)
    @Returns('boolean')
    public async BatchExists(ctx: Context, batchID: string): Promise<boolean> {
        const batchJSON = await ctx.stub.getState(batchID);
        return batchJSON.length > 0;
    }

    @Transaction(false)
    public async GetProvenance(ctx: Context, batchID: string): Promise<HistoryQueryResult[]> {
        const iterator = await ctx.stub.getHistoryForKey(batchID);
        const results: HistoryQueryResult[] = [];
        let result = await iterator.next();
        while (!result.done) {
            const historyRecord = result.value;
            let batch: Batch | null = null;
            if (historyRecord.value.length > 0) {
                batch = JSON.parse(historyRecord.value.toString()) as Batch;
            }
            const seconds = historyRecord.timestamp.seconds;
            const nanos = historyRecord.timestamp.nanos;
            const secondsNumber =
                typeof seconds === 'number' ? seconds : seconds.low;
            const timestamp = new Date(secondsNumber * 1000 + nanos / 1e6);
            results.push({
                txId: historyRecord.txId,
                timestamp: timestamp,
                record: batch,
                isDelete: historyRecord.isDelete,
            });
            result = await iterator.next();
        }
        await iterator.close();
        return results;
    }

    // GetAllBatches returns all batches found in the world state.
    @Transaction(false)
    @Returns('string')
    public async GetAllBatches(ctx: Context): Promise<string> {
        const allResults = [];
        // range query with empty string for startKey and endKey does an open-ended query of all batches in the chaincode namespace.
        const iterator = await ctx.stub.getStateByRange('', '');
        let result = await iterator.next();
        while (!result.done) {
            const strValue = result.value.value.toString();
            let record;
            try {
                record = JSON.parse(strValue) as Batch;
            } catch (err) {
                console.log(err);
                record = strValue;
            }
            allResults.push(record);
            result = await iterator.next();
        }
        await iterator.close();
        return JSON.stringify(allResults);
    }

    // Allows overwriting if the price of the batch needs to be updated.
    @Transaction()
    public async AgreeToReceiveBatch(ctx: Context, batchID: string): Promise<void> {
        batchID = requireNonEmptyStringAndTrim(batchID, 'Batch ID');

        if (!await this.BatchExists(ctx, batchID)) {
            throw new Error(`The batch ${batchID} does not exist`);
        }

        const batchString = await this.GetBatch(ctx, batchID);
        const batch = JSON.parse(batchString) as Batch;

        if (batch.Status === 'DISPENSED' || batch.Status === 'RECALLED') {
            throw new Error(`The batch ${batchID} was already ${batch.Status}`);
        }

        const clientMSPID = ctx.clientIdentity.getMSPID();
        const peerMSPID = ctx.stub.getMspID();

        if (clientMSPID !== peerMSPID) {
            throw new Error('The client identity does not match the peer identity');
        }

        if(clientMSPID === batch.CustodianID) {
            throw new Error('The current custodian cannot agree to receive the batch');
        }

        const transientMap = ctx.stub.getTransient();
        const { batchID: privateBatchID, price: privatePrice } = getTransientProperties(transientMap);

        if (privateBatchID !== batchID) {
            throw new Error(`batchID in private details ${privateBatchID} does not match the batchID in the public details ${batchID}`);
        }

        const privateDetailsJSON: BatchPrivateDetails = {
            batchID: privateBatchID,
            price: privatePrice,
        };

        await ctx.stub.putPrivateData(
            clientMSPID + 'PrivateCollection',
            privateBatchID,
            marshal(privateDetailsJSON),
        );
        
    }
}