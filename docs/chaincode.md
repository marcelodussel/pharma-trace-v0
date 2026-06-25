# Chaincode

TypeScript smart contract in `chaincode/`, packaged as `pharma-trace` on channel `mychannel`.

## Code map

| File | Purpose |
|------|---------|
| `src/pharmaTraceContract.ts` | All transactions: registration, agree, transfer, queries |
| `src/batch.ts` | `Batch` and `HistoryQueryResult` types |
| `src/utils.ts` | MSP constants, validation, transient parsing, deterministic JSON |
| `src/index.ts` | Contract export |
| `collections_config.json` | `Org2MSPPrivateCollection`, `Org3MSPPrivateCollection` |

Start with `pharmaTraceContract.ts` for business logic; `utils.ts` for shared validation and private-data helpers.

## API reference

| Function | Type | Caller | Description |
|----------|------|--------|-------------|
| `RegisterBatch` | write | Manufacturer (`Org1MSP`) | Create batch; initial custodian = Manufacturer |
| `AgreeToReceiveBatch` | write | Receiver (not current custodian) | Store private commercial terms in receiver's collection |
| `TransferCustody` | write | Current custodian | Verify receiver agreement; update `CustodianID` and `Status` |
| `GetBatch` | read | Any channel member | Public batch JSON |
| `GetProvenance` | read | Any channel member | Public history with tx IDs and timestamps |
| `GetAllBatches` | read | Any channel member | Range query over all batches |
| `BatchExists` | read | Any channel member | Boolean existence check |

### `RegisterBatch(batchID, productName, expirationDate)`

- Only Manufacturer (`Org1MSP`) may invoke.
- Sets `ManufacturerID` and `CustodianID` to Manufacturer (`Org1MSP`), `Status` to `REGISTERED`.
- Rejects duplicate batch IDs.

### `AgreeToReceiveBatch(batchID)`

- Receiver must not be the current custodian.
- Requires transient `batch_properties` with `{ batchID, price }` (`price` is a positive integer).
- Writes to `{clientMSPID}PrivateCollection` via `putPrivateData`.
- Client identity MSP must match endorsing peer MSP.

### `TransferCustody(batchID, newCustodianID, newStatus)`

- Only the current custodian may invoke.
- Requires the same transient payload used in the receiver's agree step.
- Verifies `getPrivateDataHash` in `{newCustodianID}PrivateCollection` matches SHA-256 of transient data.
- Valid statuses: `REGISTERED`, `IN_TRANSIT`, `AT_PHARMACY`, `DISPENSED`, `RECALLED`.
- Rejects transfer of `DISPENSED` or `RECALLED` batches.

### Queries

`GetBatch`, `GetProvenance`, `GetAllBatches`, and `BatchExists` are non-submitting (`@Transaction(false)`). They can run against any peer that has the chaincode installed.

## Design decisions

### Bilateral custody

A sender-only transfer (custodian updates ledger unilaterally) is intentionally rejected. The receiver must first record agreement (including commercial terms) in their private collection. The sender's transfer then proves both parties agreed to the same terms via hash comparison, following the Fabric [private data transfer](https://hyperledger-fabric.readthedocs.io/en/latest/private_data_tutorial.html) pattern.

### Transient map

Commercial fields pass through the transient map so they are not written to the transaction payload visible on the block. Both agree and transfer invocations must include identical `batch_properties`.

### Deterministic state

Public and private JSON use sorted keys and deterministic stringify (`json-stringify-deterministic`, `sort-keys-recursive`) so hashes are stable across endorsers.

### MSP naming

Logical roles (Manufacturer, Distributor, Pharmacy) map to Fabric default MSPs (`Org1MSP`, `Org2MSP`, `Org3MSP`). Custom domain or MSP names are out of scope for this repository.

## Build

```bash
cd chaincode
npm install
npm run build
```

Fabric's `deployCC` script runs the build automatically when deploying from `test-network`.

## Deferred functions

`AgreeToDispense`, `Dispense`, and `RecallBatch` are not implemented. Status values `DISPENSED` and `RECALLED` exist in validation but have no write path yet.

## Related docs

- [Architecture](architecture.md) — topology and data split
- [Getting started](getting-started.md) — deploy and demo walkthrough
