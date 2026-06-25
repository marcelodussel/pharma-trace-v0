/*
  SPDX-License-Identifier: Apache-2.0
*/

import {Object, Property} from 'fabric-contract-api';
import { BatchStatus } from './utils';

@Object()
export class Batch {
    @Property()
    public docType?: string;
  
    @Property()
    public BatchID: string = '';

    @Property()
    public ProductName: string = '';

    @Property()
    public ExpirationDate: string = '';

    @Property()
    public ManufacturerID: string = '';

    @Property()
    public CustodianID: string = '';

    @Property()
    public CreatedAt: string = '';

    @Property()
    public Status: BatchStatus = 'REGISTERED';
}

@Object()
export class HistoryQueryResult {
    @Property()
    record: Batch | null = null;

    @Property()
    txId: string = '';

    @Property()
    timestamp: Date = new Date(0);

    @Property()
    isDelete: boolean = false;
}