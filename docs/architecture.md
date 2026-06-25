# Architecture

## Problem

Pharmaceutical supply chains involve multiple independent parties. A shared ledger can record **who holds a batch** and **how custody changed over time**, without putting sensitive commercial terms (price, purchase order) on data every channel member can read.

## Network topology

PharmaTrace runs on Hyperledger Fabric's `test-network` with a third org added via `addOrg3`. One channel (`mychannel`), one chaincode (`pharma-trace`), three peer organizations.

```mermaid
flowchart LR
  subgraph clients [Client applications]
    C1[Org1 CLI / Gateway]
    C2[Org2 CLI / Gateway]
    C3[Org3 CLI / Gateway]
  end

  subgraph fabric [Fabric network]
    P1[peer0.org1<br/>7051]
    P2[peer0.org2<br/>9051]
    P3[peer0.org3<br/>11051]
    O[orderer]
    L[(ledger)]
  end

  C1 --> P1
  C2 --> P2
  C3 --> P3
  P1 & P2 & P3 --> O
  O --> L
```

Each organization endorses transactions on **its own peer**. Agree and transfer invocations require the client identity MSP to match the endorsing peer MSP, the same pattern used with Fabric Gateway in production.

## Custody flow

Full path: **Manufacturer (Org1) → Distributor (Org2) → Pharmacy (Org3)**.

Each leg uses two transactions:

```mermaid
sequenceDiagram
  participant R as Receiver org
  participant S as Sender org (custodian)
  participant L as Ledger

  R->>L: AgreeToReceiveBatch<br/>private price in collection
  S->>L: TransferCustody<br/>verify hash, update public custodian
```

| Leg | Agree (receiver) | Transfer (sender) | Public status after |
|-----|------------------|-------------------|---------------------|
| Manufacturer → Distributor | Distributor (Org2) | Manufacturer (Org1) | `IN_TRANSIT`, custodian `Org2MSP` |
| Distributor → Pharmacy | Pharmacy (Org3) | Distributor (Org2) | `AT_PHARMACY`, custodian `Org3MSP` |

The manufacturer registers the batch (`RegisterBatch`) and never agrees to receive, so there is no need for an Org1 private collection.

## Public vs private data

### Public state (`GetBatch`)

Stored on the channel ledger for every member:

| Field | Example |
|-------|---------|
| `BatchID` | `LOT-2026-001` |
| `ProductName` | `Aspirin` |
| `ExpirationDate` | `2027-12-31` |
| `ManufacturerID` | `Org1MSP` |
| `CustodianID` | current holder MSP |
| `Status` | `REGISTERED`, `IN_TRANSIT`, `AT_PHARMACY`, … |
| `CreatedAt` | transaction timestamp |

No `price` or purchase-order fields appear here.

### Private state (per-org collections)

| Collection | Org | Written by |
|------------|-----|------------|
| `Org2MSPPrivateCollection` | Distributor | Org2 in `AgreeToReceiveBatch` |
| `Org3MSPPrivateCollection` | Pharmacy | Org3 in `AgreeToReceiveBatch` |

Payload (transient map key `batch_properties`, never committed as cleartext):

```json
{ "batchID": "LOT-2026-001", "price": 100 }
```

On `TransferCustody`, the sender submits the **same** transient payload. Chaincode hashes it and compares against `getPrivateDataHash` in the receiver's collection. Mismatch or missing agreement rejects the transfer.

## Endorsement and collections

Deploy must include:

1. **Collections config** (`-cccg`) — registers private collections; without it, `putPrivateData` fails.
2. **OR chaincode endorsement policy** (`-ccep`) — each agree/transfer invoke collects one org's endorsement; channel default `MAJORITY` would block commits.

```bash
-ccep "OR('Org1MSP.peer','Org2MSP.peer','Org3MSP.peer')"
```

Private writes are additionally governed by each collection's policy in `chaincode/collections_config.json`.

## Provenance

`GetProvenance` uses `getHistoryForKey` on the batch ID. It returns **public** state transitions only (register + transfers). Private agree steps do not create public history entries as they write to org-scoped collections.

## External dependencies

| Component | Source |
|-----------|--------|
| Network, orderer, CAs | `fabric-samples/test-network` |
| Third org | `fabric-samples/test-network/addOrg3` |
| Chaincode patterns | `asset-transfer-basic`, `asset-transfer-private-data` samples |

This repository owns the chaincode and documentation. It does not fork or vendor the Fabric network scripts.

## Related docs

- [Chaincode](chaincode.md) — transaction reference
- [Getting started](getting-started.md) — deploy and demo walkthrough
