# Getting started

Set up the three-org test network, deploy chaincode, and run the full Manufacturer → Distributor → Pharmacy demo.

## Prerequisites

- Docker (running)
- Node.js 20+
- Fabric binaries and Docker images: [official install guide](https://hyperledger-fabric.readthedocs.io/en/latest/install.html)
- `fabric-samples` cloned and `peer version` working

Adjust paths below if your layout differs:

```
/path/to/
├── fabric-samples/test-network/
└── pharma-trace-v0/chaincode/
```

## Shell environment

Set Fabric paths once per terminal session (used for deploy verification and demo):

```bash
cd fabric-samples/test-network
export PATH=${PWD}/../bin:$PATH
export FABRIC_CFG_PATH=$PWD/../config/
source scripts/envVar.sh
```

## 1. Start the network

```bash
./network.sh down
./network.sh up createChannel -ca -s couchdb
```

Add the third organization:

```bash
cd addOrg3
./addOrg3.sh up
cd ..
```

Verify Org3 joined the channel:

```bash
setGlobals 3
peer channel list
```

## 2. Deploy chaincode

Fresh deploy (no prior `pharma-trace` on the channel):

```bash
./network.sh deployCC \
  -ccn pharma-trace \
  -ccp /path/to/pharma-trace-v0/chaincode \
  -ccl typescript \
  -cccg /path/to/pharma-trace-v0/chaincode/collections_config.json \
  -ccep "OR('Org1MSP.peer','Org2MSP.peer','Org3MSP.peer')"
```

On upgrade, bump `-ccv` and `-ccs` above the values from `querycommitted`.

`deployCC` builds the chaincode, installs and approves for **Org1 and Org2 only**, and commits the definition. It does not approve for Org3.

## 3. Approve chaincode on Org3

```bash
setGlobals 3
peer lifecycle chaincode install pharma-trace.tar.gz
```

Get the package ID (must match Org1/Org2):

```bash
peer lifecycle chaincode queryinstalled --output json
```

Approve with the **same version, sequence, policy, and collections** as the `deployCC` command:

```bash
peer lifecycle chaincode approveformyorg \
  -o localhost:7050 \
  --ordererTLSHostnameOverride orderer.example.com \
  --tls --cafile "$ORDERER_CA" \
  --channelID mychannel \
  --name pharma-trace \
  --version <VERSION> \
  --package-id <PACKAGE_ID> \
  --sequence <SEQUENCE> \
  --signature-policy "OR('Org1MSP.peer','Org2MSP.peer','Org3MSP.peer')" \
  --collections-config /path/to/pharma-trace-v0/chaincode/collections_config.json
```

Verify all orgs approved:

```bash
setGlobals 1
peer lifecycle chaincode querycommitted --channelID mychannel --name pharma-trace
```

Expect `Org1MSP: true`, `Org2MSP: true`, `Org3MSP: true`.

## 4. Demo (full custody path)

Register batch `LOT-2026-001`, complete two bilateral transfer legs, then query public state and provenance.

| Step | Caller | Action |
|------|--------|--------|
| 4.1 | Manufacturer (Org1) | `RegisterBatch` |
| 4.2 | Distributor (Org2) | `AgreeToReceiveBatch` (Manufacturer → Distributor) |
| 4.3 | Manufacturer (Org1) | `TransferCustody` to Distributor (`Org2MSP`) |
| 4.4 | Pharmacy (Org3) | `AgreeToReceiveBatch` (Distributor → Pharmacy) |
| 4.5 | Distributor (Org2) | `TransferCustody` to Pharmacy (`Org3MSP`) |
| 4.6 | any org | `GetBatch` |
| 4.7 | any org | `GetProvenance` |

Agree and transfer invocations use **one peer** matching the caller's org. See [architecture.md](architecture.md) for why.

### Transient payloads

```bash
BATCH_ID="LOT-2026-001"

LEG1_PROPS="{\"batchID\":\"$BATCH_ID\",\"price\":100}"
LEG1_TRANSIENT=$(echo -n "$LEG1_PROPS" | base64 -w0)

LEG2_PROPS="{\"batchID\":\"$BATCH_ID\",\"price\":150}"
LEG2_TRANSIENT=$(echo -n "$LEG2_PROPS" | base64 -w0)
```

On macOS, use `base64` without `-w0`.

### 4.1 Register batch (Manufacturer)

```bash
setGlobals 1
peer chaincode invoke -o localhost:7050 \
  --ordererTLSHostnameOverride orderer.example.com \
  --tls --cafile "$ORDERER_CA" \
  -C mychannel -n pharma-trace \
  --peerAddresses localhost:7051 --tlsRootCertFiles "$PEER0_ORG1_CA" \
  --peerAddresses localhost:9051 --tlsRootCertFiles "$PEER0_ORG2_CA" \
  --peerAddresses localhost:11051 --tlsRootCertFiles "$PEER0_ORG3_CA" \
  -c "{\"Args\":[\"RegisterBatch\",\"$BATCH_ID\",\"Aspirin\",\"2027-12-31\"]}"
```

Omit the Org3 `--peerAddresses` line if Org3 has not approved chaincode yet.

### 4.2 Manufacturer → Distributor — agree to receive (Distributor)

```bash
setGlobals 2
peer chaincode invoke -o localhost:7050 \
  --ordererTLSHostnameOverride orderer.example.com \
  --tls --cafile "$ORDERER_CA" \
  -C mychannel -n pharma-trace \
  --peerAddresses localhost:9051 --tlsRootCertFiles "$PEER0_ORG2_CA" \
  --transient "{\"batch_properties\":\"$LEG1_TRANSIENT\"}" \
  -c "{\"Args\":[\"AgreeToReceiveBatch\",\"$BATCH_ID\"]}"
```

### 4.3 Manufacturer → Distributor — transfer custody (Manufacturer)

Same transient as 4.2.

```bash
setGlobals 1
peer chaincode invoke -o localhost:7050 \
  --ordererTLSHostnameOverride orderer.example.com \
  --tls --cafile "$ORDERER_CA" \
  -C mychannel -n pharma-trace \
  --peerAddresses localhost:7051 --tlsRootCertFiles "$PEER0_ORG1_CA" \
  --transient "{\"batch_properties\":\"$LEG1_TRANSIENT\"}" \
  -c "{\"Args\":[\"TransferCustody\",\"$BATCH_ID\",\"Org2MSP\",\"IN_TRANSIT\"]}"
```

### 4.4 Distributor → Pharmacy — agree to receive (Pharmacy)

```bash
setGlobals 3
peer chaincode invoke -o localhost:7050 \
  --ordererTLSHostnameOverride orderer.example.com \
  --tls --cafile "$ORDERER_CA" \
  -C mychannel -n pharma-trace \
  --peerAddresses localhost:11051 --tlsRootCertFiles "$PEER0_ORG3_CA" \
  --transient "{\"batch_properties\":\"$LEG2_TRANSIENT\"}" \
  -c "{\"Args\":[\"AgreeToReceiveBatch\",\"$BATCH_ID\"]}"
```

### 4.5 Distributor → Pharmacy — transfer custody (Distributor)

Same transient as 4.4.

```bash
setGlobals 2
peer chaincode invoke -o localhost:7050 \
  --ordererTLSHostnameOverride orderer.example.com \
  --tls --cafile "$ORDERER_CA" \
  -C mychannel -n pharma-trace \
  --peerAddresses localhost:9051 --tlsRootCertFiles "$PEER0_ORG2_CA" \
  --transient "{\"batch_properties\":\"$LEG2_TRANSIENT\"}" \
  -c "{\"Args\":[\"TransferCustody\",\"$BATCH_ID\",\"Org3MSP\",\"AT_PHARMACY\"]}"
```

### 4.6 Confirm public state

```bash
setGlobals 3
peer chaincode query -C mychannel -n pharma-trace \
  -c "{\"Args\":[\"GetBatch\",\"$BATCH_ID\"]}"
```

**Expected:** `"CustodianID":"Org3MSP"`, `"Status":"AT_PHARMACY"`, product and manufacturer fields present, **no `price` field**.

### 4.7 Confirm provenance

```bash
peer chaincode query -C mychannel -n pharma-trace \
  -c "{\"Args\":[\"GetProvenance\",\"$BATCH_ID\"]}"
```

**Expected:** three public history entries: register at Manufacturer (`REGISTERED` / `Org1MSP`), Manufacturer → Distributor (`IN_TRANSIT` / `Org2MSP`), Distributor → Pharmacy (`AT_PHARMACY` / `Org3MSP`). Each includes a transaction ID and timestamp.

## Peer ports

| Org | Peer | Port |
|-----|------|------|
| Org1 (Manufacturer) | `peer0.org1` | `7051` |
| Org2 (Distributor) | `peer0.org2` | `9051` |
| Org3 (Pharmacy) | `peer0.org3` | `11051` |

## Troubleshooting

| Symptom | Fix |
|---------|-----|
| `Org3MSP: false` in `querycommitted` | Complete Org3 install + approve (step 3) |
| `collection ... could not be found` | Redeploy with `-cccg` and `collections_config.json` |
| `client identity does not match the peer identity` | Use matching `setGlobals` and peer port |
| Invoke succeeds but state unchanged | Redeploy with `-ccep` OR endorsement policy |
| Org3 peer unreachable | Run `addOrg3/addOrg3.sh up`; check `docker ps` |
| `receiver ... has not agreed` | Re-run the agree step for that leg before transfer |
| `have not agreed to the same price` | Use identical transient on agree and transfer for the same leg |
| `Only the current custodian can transfer custody` | Complete Manufacturer → Distributor (4.2–4.3) before Distributor → Pharmacy transfer (4.5) |

## Related docs

- [Architecture](architecture.md) — topology and data model
- [Chaincode](chaincode.md) — transaction reference
