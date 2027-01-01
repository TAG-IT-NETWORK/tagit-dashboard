/**
 * The plain words for a failed request, checked against errors as viem and wagmi
 * really build them. Their messages normally name the chain, and the word "chain"
 * alone used to be taken for a wallet on the wrong network.
 */
import { describe, expect, it } from "vitest";
import {
  CallExecutionError,
  ChainMismatchError,
  ContractFunctionExecutionError,
  ContractFunctionRevertedError,
  ExecutionRevertedError,
  InsufficientFundsError,
  TransactionExecutionError,
  UserRejectedRequestError,
  encodeErrorResult,
} from "viem";
import { baseSepolia } from "viem/chains";
import { TAGITCoreABI } from "../abis/TAGITCore";
import { parseContractError } from "../errors";

const request = { chain: baseSepolia, to: baseSepolia.contracts.multicall3.address };
const sending = (cause: ConstructorParameters<typeof TransactionExecutionError>[0]) =>
  new TransactionExecutionError(cause, { ...request, account: null });

describe("parseContractError", () => {
  it.each([
    ["viem's", new CallExecutionError(new ExecutionRevertedError({}), request)],
    ["wagmi's own, without a name", new Error("unknown reason")],
  ])("says that the contract refused it when no reason is given: %s", (_which, error) => {
    expect(parseContractError(error)).toMatchObject({
      message: "The contract refused this. Nothing changed.",
      isNetworkError: false,
      isUserRejection: false,
    });
  });

  it("tells staff to add funds, not to switch networks, when they cannot pay the fee", () => {
    const error = sending(new InsufficientFundsError());
    expect(error.message).toMatch(/chain/i);
    expect(parseContractError(error)).toMatchObject({
      code: "INSUFFICIENT_FUNDS",
      isNetworkError: false,
    });
  });

  it("still recognises a wallet on the wrong network", () => {
    const error = sending(new ChainMismatchError({ chain: baseSepolia, currentChainId: 1 }));
    expect(parseContractError(error)).toMatchObject({ isNetworkError: true });
  });

  it("recognises wagmi's error for a wallet on the wrong network", () => {
    const error = Object.assign(new Error("The current chain of the connector does not match"), {
      name: "ConnectorChainMismatchError",
    });
    expect(parseContractError(error)).toMatchObject({ isNetworkError: true });
  });

  it("still recognises a cancelled request", () => {
    const error = sending(new UserRejectedRequestError(new Error("no")));
    expect(parseContractError(error)).toMatchObject({ isUserRejection: true });
  });

  it("still names a reason that the contract gave", () => {
    const abi = TAGITCoreABI;
    const data = encodeErrorResult({ abi, errorName: "TokenNotFound", args: [7n] });
    const cause = new ContractFunctionRevertedError({ abi, data, functionName: "flag" });
    const error = new ContractFunctionExecutionError(cause, {
      abi,
      functionName: "flag",
      args: [7n],
    });
    expect(parseContractError(error)).toMatchObject({
      message: "Transaction failed: TokenNotFound",
      isNetworkError: false,
    });
  });
});
