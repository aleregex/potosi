# Break It

The `/break-it` screen runs five attacks against the protocol rules. Today every run is **simulated**: it builds its own
fresh in-memory world (no network, no keys), sets the scene with ordinary operations, sends the attack, and then runs the
legitimate version of the same action in the same world. Runs do not share anything. The logic is in
`lib/potosi/break-it.ts`; its tests are in `lib/potosi/__tests__/break-it.test.ts`.

| Attack | What it tries | Rejection (code) | Control that must succeed |
|---|---|---|---|
| Take too many dollars | Mint the smallest unit (0.0000001 PTSI) above the limit | `AboveLimit` (4) | Mint exactly the limit |
| Lying oracle | One oracle reports double the price, then mint what that price would allow | `AboveLimit` (4) | Mint the true limit |
| Frozen collateral | Mint from a position whose bond the issuer froze | `PositionFrozen` (8) | Another, unfrozen account mints |
| Thieving agent | The agent key withdraws the owner's collateral | `NotAuthorized` (1) | The agent tops up within its limit (`agent_topup`) |
| Weekend | Mint to the maximum when the official price is 100 hours old | `StalePrice` (5) | Repay the debt on the same old data |

In the lying oracle run the false reading is out of range, so the median drops it and the mint price does not rise.

The counter "Got through" goes up if an attack succeeds, or is rejected for a different reason than the one in the table.
