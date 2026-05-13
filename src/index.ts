// ===== TYPES =====

export interface RetryOptions {
  attempts?: number;
  delay?: number;
  maxDelay?: number;
  factor?: number;
  jitter?: boolean;
  retryIf?: (error: unknown) => boolean;
  onRetry?: (error: unknown, attempt: number) => void;
}

export interface RetryResult<T> {
  value: T;
  attempts: number;
  elapsed: number;
}

export interface RetryAttempt {
  attempt: number;
  error: unknown;
  delay: number;
}

// ===== HELPERS =====

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function calculateDelay(attempt: number, base: number, factor: number, maxDelay: number, jitter: boolean): number {
  let delay = base * Math.pow(factor, attempt - 1);
  delay = Math.min(delay, maxDelay);
  if (jitter) {
    delay = delay * (0.5 + Math.random() * 0.5);
  }
  return Math.round(delay);
}

// ===== CORE RETRY =====

export async function retry<T>(
  fn: () => Promise<T>,
  options: RetryOptions = {}
): Promise<T> {
  const {
    attempts = 3,
    delay = 1000,
    maxDelay = 30000,
    factor = 2,
    jitter = false,
    retryIf,
    onRetry,
  } = options;

  let lastError: unknown;

  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;

      if (retryIf && !retryIf(error)) throw error;
      if (attempt === attempts) throw error;
      if (onRetry) onRetry(error, attempt);

      const wait = calculateDelay(attempt, delay, factor, maxDelay, jitter);
      await sleep(wait);
    }
  }

  throw lastError;
}

// ===== RETRY WITH RESULT =====

export async function retryWithResult<T>(
  fn: () => Promise<T>,
  options: RetryOptions = {}
): Promise<RetryResult<T>> {
  const start = Date.now();
  const {
    attempts = 3,
    delay = 1000,
    maxDelay = 30000,
    factor = 2,
    jitter = false,
    retryIf,
    onRetry,
  } = options;

  let lastError: unknown;

  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const value = await fn();
      return { value, attempts: attempt, elapsed: Date.now() - start };
    } catch (error) {
      lastError = error;

      if (retryIf && !retryIf(error)) throw error;
      if (attempt === attempts) throw error;
      if (onRetry) onRetry(error, attempt);

      const wait = calculateDelay(attempt, delay, factor, maxDelay, jitter);
      await sleep(wait);
    }
  }

  throw lastError;
}

// ===== RETRY WITH CALLBACK =====

export async function retryWithCallback<T>(
  fn: () => Promise<T>,
  onAttempt: (info: RetryAttempt) => void,
  options: RetryOptions = {}
): Promise<T> {
  const {
    attempts = 3,
    delay = 1000,
    maxDelay = 30000,
    factor = 2,
    jitter = false,
    retryIf,
  } = options;

  let lastError: unknown;

  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;

      if (retryIf && !retryIf(error)) throw error;
      if (attempt === attempts) throw error;

      const wait = calculateDelay(attempt, delay, factor, maxDelay, jitter);
      onAttempt({ attempt, error, delay: wait });
      await sleep(wait);
    }
  }

  throw lastError;
}

// ===== RETRY FOREVER (until success) =====

export async function retryForever<T>(
  fn: () => Promise<T>,
  options: Omit<RetryOptions, 'attempts'> = {}
): Promise<T> {
  const {
    delay = 1000,
    maxDelay = 30000,
    factor = 2,
    jitter = false,
    retryIf,
    onRetry,
  } = options;

  let attempt = 0;

  while (true) {
    attempt++;
    try {
      return await fn();
    } catch (error) {
      if (retryIf && !retryIf(error)) throw error;
      if (onRetry) onRetry(error, attempt);

      const wait = calculateDelay(attempt, delay, factor, maxDelay, jitter);
      await sleep(wait);
    }
  }
}

// ===== RETRY DECORATOR (returns a wrapped function) =====

export function retryable<T extends (...args: unknown[]) => Promise<unknown>>(
  fn: T,
  options: RetryOptions = {}
): T {
  const wrapped = async function (this: unknown, ...args: unknown[]): Promise<unknown> {
    return retry(() => fn.apply(this, args), options);
  } as T;

  return wrapped;
}

// ===== BULK RETRY (retry multiple functions) =====

export async function retryAll(
  fns: Array<() => Promise<unknown>>,
  options: RetryOptions = {}
): Promise<unknown[]> {
  return Promise.all(fns.map(fn => retry(fn, options)));
}

export async function retrySettled(
  fns: Array<() => Promise<unknown>>,
  options: RetryOptions = {}
): Promise<PromiseSettledResult<unknown>[]> {
  return Promise.allSettled(fns.map(fn => retry(fn, options)));
}

// ===== DELAY CALCULATION (exposed for testing) =====

export function getDelay(
  attempt: number,
  options: { delay?: number; factor?: number; maxDelay?: number; jitter?: boolean } = {}
): number {
  return calculateDelay(
    attempt,
    options.delay ?? 1000,
    options.factor ?? 2,
    options.maxDelay ?? 30000,
    options.jitter ?? false
  );
}

// ===== FIXED DELAY RETRY =====

export async function retryFixed<T>(
  fn: () => Promise<T>,
  fixedDelay: number = 1000,
  attempts: number = 3
): Promise<T> {
  return retry(fn, { delay: fixedDelay, factor: 1, attempts, jitter: false });
}

// ===== LINEAR BACKOFF =====

export async function retryLinear<T>(
  fn: () => Promise<T>,
  options: { attempts?: number; delay?: number; maxDelay?: number } = {}
): Promise<T> {
  const { attempts = 3, delay = 1000, maxDelay = 30000 } = options;
  return retry(fn, { attempts, delay, maxDelay, factor: 1, jitter: false });
}

// ===== NO DELAY RETRY =====

export async function retryImmediate<T>(
  fn: () => Promise<T>,
  attempts: number = 3
): Promise<T> {
  let lastError: unknown;

  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      if (attempt === attempts) throw error;
    }
  }

  throw lastError;
}
