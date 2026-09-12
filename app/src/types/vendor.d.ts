/**
 * Ambient declarations for dependencies that ship no TypeScript types.
 * Kept deliberately narrow — just enough to use them safely, not a full port.
 */

declare module "@biowasm/aioli" {
  export interface AioliToolSpec {
    tool: string;
    version: string;
    program?: string;
    urlPrefix?: string;
    loading?: "eager" | "lazy";
    reinit?: boolean;
  }
  export interface AioliConfig {
    urlaioli?: string;
    printInterleaved?: boolean;
    callback?: (msg: unknown) => void;
    debug?: boolean;
  }
  export interface AioliFile {
    name: string;
    data: string | Blob | ArrayBuffer;
  }
  export default class Aioli {
    constructor(tools: string | AioliToolSpec | (string | AioliToolSpec)[], config?: AioliConfig);
    /** Mount files/blobs/URLs into the worker's virtual filesystem. Returns their paths. */
    mount(files: AioliFile[] | File[] | string[]): Promise<string[]>;
    /** Run a shell-style command line; resolves with stdout. */
    exec(command: string, args?: string[]): Promise<string>;
    cat(path: string): Promise<string>;
    ls(path: string): Promise<unknown>;
    download(path: string): Promise<string>;
    cd(path: string): Promise<void>;
    mkdir(path: string): Promise<boolean>;
  }
}

declare module "biomsa" {
  export interface BiomsaOptions {
    /** "amino" | "nucleic" */
    type?: "amino" | "nucleic" | "auto";
    gapopen?: number;
    gapextend?: number;
    method?: string;
    debug?: boolean;
  }
  const biomsa: {
    align(sequences: string[], options?: BiomsaOptions): Promise<string[]>;
  };
  export default biomsa;
}

/**
 * 3Dmol.js ships its own .d.ts for the package root, but the UMD build we import
 * directly (to keep it in its own lazy chunk) is untyped. The panel uses it through a
 * deliberately small surface.
 */
declare module "3dmol/build/3Dmol-min.js" {
  const $3Dmol: any;
  export default $3Dmol;
}
