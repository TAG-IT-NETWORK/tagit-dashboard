import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";

import { StepExport } from "../step-export";
import type { BatchDto } from "@/lib/catalog/batch-types";

/** ADMIN-UX-1: after the items are made, binding is the one big next step. */

const batch = {
  id: "bat_01TESTBATCH000000000000000",
  templateId: "tpl_01TESTTEMPLATE0000000000000",
  size: 3,
  state: "minted",
  txHash: null,
  tokenStart: "70",
  tokenEnd: "72",
  actor: "staff@example",
  facts: null,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
} as BatchDto;

afterEach(cleanup);

describe("StepExport", () => {
  it("leads to the binding station with a large button, not a text link", () => {
    render(<StepExport templateId={batch.templateId} batch={batch} progress={null} />);
    const next = screen.getByRole("region", { name: "Next: attach a tag to each item" });
    const link = within(next).getByRole("link", { name: /Open the binding station/ });
    expect(link.getAttribute("href")).toBe(
      `/catalog/${batch.templateId}/batch/bind?batch=${batch.id}`,
    );
  });

  it("keeps the labels download, as a second choice", () => {
    render(<StepExport templateId={batch.templateId} batch={batch} progress={null} />);
    const download = screen.getByRole("link", { name: /Download labels CSV/ });
    expect(download.getAttribute("href")).toBe(`/api/catalog-proxy/batches/${batch.id}/export.csv`);
  });
});
