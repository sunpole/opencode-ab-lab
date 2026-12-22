// RPC-контракт AB Lab для типизированных клиентов и GUI (id: "u-ab-lab").
import { Rpc } from "@opencode/plugin/rpc"
import { RPC_ID, RPC_VERSION, RPC_METHODS, RPC_DEFINITION } from "./rpc-contract.mjs"

export const AbLabRpc = Rpc.define(RPC_DEFINITION)

export { RPC_ID, RPC_VERSION, RPC_METHODS, RPC_DEFINITION }
