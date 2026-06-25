# PharmaTrace

Hyperledger Fabric chaincode for multi-party pharmaceutical batch custody: a shared audit trail of **who holds each batch** and **how custody changed**, without putting commercial terms on the public ledger.

**Stack:** Fabric 2.x · TypeScript chaincode · three-org test network ([`fabric-samples`](https://github.com/hyperledger/fabric-samples))

## Problem

Pharma supply chains span independent organizations. Each handoff involves commercial terms (price, purchase order) that should not be visible to every channel member, while custody and provenance must be auditable by all parties.

## Solution

PharmaTrace records batch identity, custodian, and status on the channel ledger. At each custody handoff, the **receiver agrees** to commercial terms stored in an org-scoped **private data collection**; the **sender transfers** only after chaincode verifies both parties agreed to the same terms (hash match). Queries expose public state and full provenance; price never appears in `GetBatch`.

## Organizations

| Role | Fabric org | MSP | Peer port |
|------|------------|-----|-----------|
| Manufacturer | Org1 | `Org1MSP` | `7051` |
| Distributor | Org2 | `Org2MSP` | `9051` |
| Pharmacy | Org3 | `Org3MSP` | `11051` |

One channel (`mychannel`), one chaincode (`pharma-trace`). The network runs on `fabric-samples/test-network` with Org3 added via `addOrg3`.

## Custody flow

Full path: **Manufacturer → Distributor → Pharmacy**. Registration is manufacturer-only; each transfer leg requires two transactions:

| Step | Caller | Transaction | Effect |
|------|--------|-------------|--------|
| 1 | Manufacturer (Org1) | `RegisterBatch` | Batch created; custodian = Manufacturer |
| 2 | Distributor (Org2) | `AgreeToReceiveBatch` | Private price stored in `Org2MSPPrivateCollection` |
| 3 | Manufacturer (Org1) | `TransferCustody` → Distributor | Public custodian + `IN_TRANSIT` |
| 4 | Pharmacy (Org3) | `AgreeToReceiveBatch` | Private price stored in `Org3MSPPrivateCollection` |
| 5 | Distributor (Org2) | `TransferCustody` → Pharmacy | Public custodian + `AT_PHARMACY` |
| 6 | any org | `GetBatch` / `GetProvenance` | Confirm public state and history |

Sender-only transfers are rejected. The receiver must agree before the current custodian can move the batch.

## Public vs private data

**Public ledger** (`GetBatch`): `BatchID`, `ProductName`, `ExpirationDate`, `ManufacturerID`, `CustodianID`, `Status`, `CreatedAt` (no price).

**Private collections** (per receiver org): commercial terms via transient map `batch_properties`:

```json
{ "batchID": "LOT-2026-001", "price": 100 }
```

`GetProvenance` returns public state history only (register + transfers). Private agree steps do not appear in provenance.

## Fabric features used

- **Private data collections** — `collections_config.json` defines `Org2MSPPrivateCollection` and `Org3MSPPrivateCollection`
- **Transient map** — commercial fields never written to the transaction payload on the block
- **Hash verification** — `TransferCustody` compares transient SHA-256 against `getPrivateDataHash` in the receiver's collection
- **OR endorsement policy** — each agree/transfer invoke endorses on one org's peer (`-ccep` required at deploy)
- **MSP access control** — only Manufacturer registers; only the current custodian transfers; client identity must match endorsing peer

## Included and deferred

| Included | Deferred |
|----------|----------|
| Batch registration, bilateral custody (Manufacturer → Distributor → Pharmacy) | Dispense (`AgreeToDispense`, `Dispense`) |
| Private commercial data at handoff | Recall (`RecallBatch`) |
| Provenance query | Private prescription data |
| CLI demo on test-network | REST API, custom network repo, K8s/CCAAS |

## Repository layout

```
pharma-trace-v0/
├── chaincode/
│   ├── src/pharmaTraceContract.ts   # smart contract
│   └── collections_config.json      # private collections
└── docs/
    ├── architecture.md              # topology, data model, endorsement
    ├── chaincode.md                 # API reference, design notes
    └── getting-started.md           # network setup + demo walkthrough
```

## Run it

**Prerequisites:** Docker, Node.js 20+, [Fabric binaries and samples](https://hyperledger-fabric.readthedocs.io/en/latest/install.html).

See [docs/getting-started.md](docs/getting-started.md) for network setup, chaincode deploy, and the full demo (`LOT-2026-001` through Manufacturer → Distributor → Pharmacy).

## Documentation

| Doc | Contents |
|-----|----------|
| [Architecture](docs/architecture.md) | Network topology, custody sequence, endorsement |
| [Chaincode](docs/chaincode.md) | Transaction API, validations, source map |
| [Getting started](docs/getting-started.md) | Deploy and end-to-end CLI demo |

## License

Apache-2.0 — see [LICENSE](LICENSE).
