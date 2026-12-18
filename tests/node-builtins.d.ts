declare const process: {
  env: Record<string, string | undefined>;
};

declare module 'node:test' {
  interface TestOptions {
    skip?: boolean | string;
  }
  interface TestContext {
    skip: (message?: string) => void;
  }
  function test(name: string, fn: (t: TestContext) => void | Promise<void>): void;
  function test(name: string, options: TestOptions, fn: (t: TestContext) => void | Promise<void>): void;
  export default test;
}
declare module 'node:assert/strict' {
  const assert: {
    equal: (actual: unknown, expected: unknown, message?: string) => void;
    notEqual: (actual: unknown, expected: unknown, message?: string) => void;
    deepEqual: (actual: unknown, expected: unknown, message?: string) => void;
    ok: (value: unknown, message?: string) => asserts value;
    rejects: (
      fn: (() => Promise<unknown>) | Promise<unknown>,
      error?: RegExp | ((err: unknown) => boolean),
      message?: string,
    ) => Promise<void>;
  };
  export default assert;
}
