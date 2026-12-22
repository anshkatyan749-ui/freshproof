import type { FreshproofConfig } from "./types.ts";
export declare const WORKFLOW_TEMPLATE = "name: freshproof\n\non:\n  pull_request:\n  push:\n    branches: [main]\n\npermissions:\n  contents: read\n  pull-requests: write\n\njobs:\n  fresh-clone:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n\n      # If your project needs a specific runtime, set it up before freshproof:\n      # - uses: actions/setup-node@v4\n      #   with:\n      #     node-version-file: .nvmrc\n\n      - uses: anshkatyan749-ui/freshproof@v1\n        with:\n          # steps: \"npm ci\"        # optional: override the commands read from README\n          # test: \"npm test\"       # optional: override the auto-detected test command\n          timeout: \"300\"           # seconds allowed per step\n";
export interface InitOptions {
    cwd: string;
    force?: boolean;
    workflow?: boolean;
    skill?: boolean;
    skillDir?: string;
}
export interface InitResult {
    root: string;
    written: string[];
    skipped: string[];
    config: FreshproofConfig | null;
    notes: string[];
}
export declare function initProject(options: InitOptions): Promise<InitResult>;
export declare function hasReadmeQuickstart(cwd: string): boolean;
