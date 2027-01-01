/**
 * What to tell staff about each request on an item: `done` once the chain has
 * confirmed it, and `why` the contract may have refused it.
 *
 * The chain does not say which of its rules was broken, so `why` names the rules
 * the contract checks (TAGITCore.sol), and only as a possibility.
 */
export const ITEM_REQUESTS = {
  mint: {
    done: "Item minted.",
    why: "Your wallet may not be allowed to mint.",
  },
  bind: {
    done: "Tag bound.",
    why: "Your wallet may not be allowed to bind tags, the item may already have a tag, or this tag may be on another item.",
  },
  activate: {
    done: "Item activated.",
    why: "Your wallet may not be allowed to do it, or the item may have no tag yet or be active already.",
  },
  claim: {
    done: "Item claimed.",
    why: "Your wallet may not be allowed to do it, or the item may not be active yet or be claimed already.",
  },
  transfer: {
    done: "Item passed to its new owner.",
    why: "Only the current owner can do it, only with a claimed item, and only to someone else.",
  },
  flag: {
    done: "Item flagged.",
    why: "Your wallet may not be allowed to do it, or the item may be flagged already or have no tag yet.",
  },
  approve: {
    done: "Approval confirmed.",
    why: "Your wallet may not be allowed to do it or may have approved already, or the first approval may name another owner.",
  },
  resolve: {
    done: "Item resolved.",
    why: "Your wallet may not be allowed to do it, or two different wallets may not have approved this owner yet.",
  },
  recycle: {
    done: "Item recycled.",
    why: "Your wallet may not be allowed to do it, or the item may be recycled already.",
  },
  // The Assembly Line shows a tick for a step that is done.
  batchMint: {
    why: "Your wallet may not be allowed to mint.",
  },
  batchBind: {
    why: "Your wallet may not be allowed to bind tags, or one of these tags may be on another item.",
  },
  batchActivate: {
    why: "Your wallet may not be allowed to activate items.",
  },
} as const;
