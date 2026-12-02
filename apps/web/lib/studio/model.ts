import type {
  Correction,
  FileEvidence,
  Finding,
  Profile,
  Scope,
  Validation,
} from "./schema.ts";
export type Actor = {
  id: string;
  name: string;
  role: "preparer" | "approver" | "admin" | "viewer";
};
export type Config = {
  id: string;
  version: number;
  profile: Profile;
  hash: string;
  createdBy: string;
  at: string;
  approvedBy?: string;
  approvedAt?: string;
  qualification?: {
    by: string;
    at: string;
    sourceHash: string;
    targetHash: string;
    reference: string;
    negativeTest: boolean;
  };
  ruleTests: Record<
    string,
    { by: string; at: string; passCsv: string; failCsv: string; hash: string }
  >;
};
export type Proposal = {
  id: string;
  at: string;
  by: string;
  changes: Correction[];
  reason: string;
  financial: boolean;
  approvedBy?: string;
  approvedAt?: string;
  resultFileIds?: string[];
};
export type Release = {
  id: string;
  at: string;
  by: string;
  configId: string;
  runId: string;
  inputHash: string;
  output: string;
  manifest: Record<string, unknown>;
  artifacts: Record<string, string>;
};
export type Verification = {
  id: string;
  releaseId: string;
  kind: "loaded" | "consolidated";
  at: string;
  by: string;
  status: "PASS" | "FAIL" | "BLOCKED";
  findings: Finding[];
  actualId: string;
  expectedId?: string;
  expectedApproval?: { by: string; reference: string };
};
export type AuditEvent = {
  seq: number;
  at: string;
  actor: string;
  action: string;
  detail: Record<string, unknown>;
  previous: string;
  hash: string;
};
export type Workspace = {
  schema: 1;
  revision: number;
  configs: Config[];
  activeConfigId?: string;
  scope: Scope;
  files: FileEvidence[];
  runs: Validation[];
  proposals: Proposal[];
  releases: Release[];
  verifications: Verification[];
  expectedApprovals: Record<string, { by: string; reference: string }>;
  audit: AuditEvent[];
  automation?: {
    enabled: true;
    at: string;
    status: "PASS" | "FAIL" | "BLOCKED";
    message: string;
    runId?: string;
  };
};
export function emptyWorkspace(): Workspace {
  return {
    schema: 1,
    revision: 0,
    configs: [],
    scope: {
      scenario: "Actual",
      year: "FY26",
      period: "Nov",
      entities: ["US01"],
    },
    files: [],
    runs: [],
    proposals: [],
    releases: [],
    verifications: [],
    expectedApprovals: {},
    audit: [],
  };
}
export class AppError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}
