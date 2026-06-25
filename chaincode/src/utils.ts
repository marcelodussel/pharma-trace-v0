/*
  SPDX-License-Identifier: Apache-2.0
*/

import { createHash } from 'crypto';
import stringify from 'json-stringify-deterministic';
import sortKeysRecursive from 'sort-keys-recursive';

const VALID_STATUSES = ['REGISTERED', 'IN_TRANSIT', 'AT_PHARMACY', 'DISPENSED', 'RECALLED'] as const;

export type BatchStatus = (typeof VALID_STATUSES)[number];

export interface BatchPrivateDetails {
    batchID: string;
    price: number;
}

export const MANUFACTURER_MSP = 'Org1MSP';
export const DISTRIBUTOR_MSP = 'Org2MSP';
export const PHARMACY_MSP = 'Org3MSP';

export function requireValidBatchStatus(status: string): BatchStatus {
    if (!(VALID_STATUSES as readonly string[]).includes(status)) {
        throw new Error(`Invalid batch status: ${status}`);
    }
    return status as BatchStatus;
}

export function requireNonEmptyStringAndTrim(arg: unknown, field: string): string {
    if (typeof arg !== "string") {
        throw new Error(`${field} must be a string`);
    }

    if (arg.trim().length === 0) {
        throw new Error(`${field} must not be empty`);
    }

    return arg.trim();
}

export function positiveNumber(arg: unknown, errorMessage: string): number {
    if (typeof arg !== "number" || arg < 1) {
        throw new Error(errorMessage);
    }

    return arg;
}

export function requireValidDate(arg: unknown, field: string): string {
    const trimmed = requireNonEmptyStringAndTrim(arg, field);
    if (Number.isNaN(Date.parse(trimmed))) {
        throw new Error(`${field} must be a valid date`);
    }

    return trimmed;
}

export function sha256(bytes: Buffer): Buffer {
    return createHash('sha256').update(bytes).digest();
}

export function marshal(o: object): Buffer {
    return Buffer.from(stringify(sortKeysRecursive(o)));
}

export function getTransientProperties(transientMap: Map<string, Uint8Array>): BatchPrivateDetails {
    const propertiesBuffer = transientMap.get('batch_properties');
    if (!propertiesBuffer?.length) {
        throw new Error('no batch properties');
    }
    const propertiesJSON = propertiesBuffer.toString();
    const properties = JSON.parse(propertiesJSON) as Partial<BatchPrivateDetails>;

    const privateBatchID = requireNonEmptyStringAndTrim(properties.batchID, 'batchID field must be a non-empty string');
    const privatePrice = positiveNumber(properties.price, 'price field must be a positive integer');

    return { batchID: privateBatchID, price: privatePrice };
}