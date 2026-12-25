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
    printInterleaved?: boolean;
    callback?: (msg: unknown) => void;
    debug?: boolean;
  }
  export interface AioliFile {
    name: string;
    data: string | Blob | ArrayBuffer;
  }
  /** With `printInterleaved: false`, `exec` resolves with both streams. */
  export interface AioliCli {
    /** Mount files/blobs/URLs into the worker's virtual filesystem. Returns their paths. */
    mount(files: AioliFile[] | File[] | string[]): Promise<string[]>;
    exec(command: string, args?: string[]): Promise<{ stdout: string; stderr: string }>;
    /** false when the file does not exist */
    cat(path: string): Promise<string | false>;
    close(): Promise<void>;
    ls(path: string): Promise<unknown>;
    download(path: string): Promise<string>;
    cd(path: string): Promise<void>;
    mkdir(path: string): Promise<boolean>;
  }
  /** The constructor returns a promise of the client, not the client. */
  const Aioli: { new (tools: string | AioliToolSpec | (string | AioliToolSpec)[], config?: AioliConfig): Promise<AioliCli> };
  export default Aioli;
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
