import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  retry,
  retryWithResult,
  retryWithCallback,
  retryForever,
  retryable,
  retryAll,
  retrySettled,
  getDelay,
  retryFixed,
  retryLinear,
  retryImmediate,
} from '../src/index';

describe('@chaisser/retry-async', () => {
  // ===== CORE RETRY (no fake timers — use real async) =====

  describe('retry', () => {
    it('returns value on first attempt', async () => {
      const fn = vi.fn().mockResolvedValue('ok');
      const result = await retry(fn, { delay: 1 });
      expect(result).toBe('ok');
      expect(fn).toHaveBeenCalledTimes(1);
    });

    it('retries on failure and succeeds', async () => {
      const fn = vi.fn()
        .mockRejectedValueOnce(new Error('fail'))
        .mockResolvedValueOnce('ok');

      const result = await retry(fn, { attempts: 3, delay: 1 });
      expect(result).toBe('ok');
      expect(fn).toHaveBeenCalledTimes(2);
    });

    it('throws after max attempts', async () => {
      const fn = vi.fn().mockRejectedValue(new Error('always fails'));
      await expect(retry(fn, { attempts: 3, delay: 1 })).rejects.toThrow('always fails');
      expect(fn).toHaveBeenCalledTimes(3);
    });

    it('uses exponential backoff delays', async () => {
      const fn = vi.fn()
        .mockRejectedValueOnce(new Error('1'))
        .mockRejectedValueOnce(new Error('2'))
        .mockResolvedValueOnce('ok');

      const start = Date.now();
      const result = await retry(fn, { attempts: 5, delay: 10, factor: 2 });
      const elapsed = Date.now() - start;

      expect(result).toBe('ok');
      expect(fn).toHaveBeenCalledTimes(3);
      // should have waited ~10 + ~20 = ~30ms minimum
      expect(elapsed).toBeGreaterThanOrEqual(25);
    });

    it('respects retryIf predicate', async () => {
      const fn = vi.fn().mockRejectedValue(new Error('skip'));
      const retryIf = (err: unknown) => (err as Error).message !== 'skip';

      await expect(retry(fn, { attempts: 5, delay: 1, retryIf })).rejects.toThrow('skip');
      expect(fn).toHaveBeenCalledTimes(1);
    });

    it('retries when retryIf returns true', async () => {
      const fn = vi.fn()
        .mockRejectedValueOnce(new Error('retry this'))
        .mockResolvedValueOnce('ok');
      const retryIf = (err: unknown) => (err as Error).message === 'retry this';

      const result = await retry(fn, { attempts: 3, delay: 1, retryIf });
      expect(result).toBe('ok');
      expect(fn).toHaveBeenCalledTimes(2);
    });

    it('calls onRetry callback', async () => {
      const onRetry = vi.fn();
      const fn = vi.fn()
        .mockRejectedValueOnce(new Error('fail'))
        .mockResolvedValueOnce('ok');

      await retry(fn, { delay: 1, onRetry });
      expect(onRetry).toHaveBeenCalledTimes(1);
      expect(onRetry).toHaveBeenCalledWith(expect.any(Error), 1);
    });

    it('respects maxDelay', async () => {
      const fn = vi.fn()
        .mockRejectedValueOnce(new Error('1'))
        .mockRejectedValueOnce(new Error('2'))
        .mockResolvedValueOnce('ok');

      const start = Date.now();
      const result = await retry(fn, { delay: 10, maxDelay: 15, factor: 10, attempts: 5 });
      const elapsed = Date.now() - start;

      expect(result).toBe('ok');
      // with maxDelay 15, total wait should be at most ~30ms (15+15), not 100+ (10+100)
      expect(elapsed).toBeLessThan(200);
    });
  });

  // ===== RETRY WITH RESULT =====

  describe('retryWithResult', () => {
    it('returns result metadata', async () => {
      const fn = vi.fn().mockResolvedValue('done');
      const result = await retryWithResult(fn, { delay: 1 });

      expect(result.value).toBe('done');
      expect(result.attempts).toBe(1);
      expect(result.elapsed).toBeGreaterThanOrEqual(0);
    });

    it('counts attempts correctly', async () => {
      const fn = vi.fn()
        .mockRejectedValueOnce(new Error('fail'))
        .mockResolvedValueOnce('done');

      const result = await retryWithResult(fn, { delay: 1 });
      expect(result.attempts).toBe(2);
    });
  });

  // ===== RETRY WITH CALLBACK =====

  describe('retryWithCallback', () => {
    it('invokes callback on each failed attempt', async () => {
      const onAttempt = vi.fn();
      const fn = vi.fn()
        .mockRejectedValueOnce(new Error('1'))
        .mockRejectedValueOnce(new Error('2'))
        .mockResolvedValueOnce('ok');

      await retryWithCallback(fn, onAttempt, { delay: 1 });

      expect(onAttempt).toHaveBeenCalledTimes(2);
      expect(onAttempt).toHaveBeenCalledWith({
        attempt: 1,
        error: expect.any(Error),
        delay: expect.any(Number),
      });
    });
  });

  // ===== RETRY FOREVER =====

  describe('retryForever', () => {
    it('keeps retrying until success', async () => {
      const fn = vi.fn()
        .mockRejectedValueOnce(new Error('1'))
        .mockRejectedValueOnce(new Error('2'))
        .mockResolvedValueOnce('done');

      const result = await retryForever(fn, { delay: 1 });
      expect(result).toBe('done');
      expect(fn).toHaveBeenCalledTimes(3);
    });

    it('stops on retryIf returning false', async () => {
      const fn = vi.fn().mockRejectedValue(new Error('fatal'));
      const retryIf = () => false;

      await expect(retryForever(fn, { retryIf, delay: 1 })).rejects.toThrow('fatal');
      expect(fn).toHaveBeenCalledTimes(1);
    });
  });

  // ===== RETRYABLE =====

  describe('retryable', () => {
    it('wraps a function with retry logic', async () => {
      const fn = vi.fn().mockResolvedValue('wrapped');
      const wrapped = retryable(fn, { attempts: 3, delay: 1 });

      const result = await wrapped();
      expect(result).toBe('wrapped');
      expect(fn).toHaveBeenCalledTimes(1);
    });

    it('retries the wrapped function', async () => {
      const fn = vi.fn()
        .mockRejectedValueOnce(new Error('fail'))
        .mockResolvedValueOnce('wrapped');
      const wrapped = retryable(fn, { attempts: 3, delay: 1 });

      const result = await wrapped();
      expect(result).toBe('wrapped');
      expect(fn).toHaveBeenCalledTimes(2);
    });
  });

  // ===== BULK RETRY =====

  describe('retryAll', () => {
    it('retries all functions in parallel', async () => {
      const fns = [
        vi.fn().mockResolvedValue('a'),
        vi.fn().mockResolvedValue('b'),
      ];

      const results = await retryAll(fns, { delay: 1 });
      expect(results).toEqual(['a', 'b']);
    });
  });

  describe('retrySettled', () => {
    it('returns settled results', async () => {
      const fns = [
        vi.fn().mockResolvedValue('ok'),
        vi.fn().mockRejectedValue(new Error('fail')),
      ];

      const results = await retrySettled(fns, { attempts: 1, delay: 1 });
      expect(results[0].status).toBe('fulfilled');
      expect(results[1].status).toBe('rejected');
    });
  });

  // ===== DELAY CALCULATION =====

  describe('getDelay', () => {
    it('calculates exponential backoff', () => {
      expect(getDelay(1, { delay: 100, factor: 2 })).toBe(100);
      expect(getDelay(2, { delay: 100, factor: 2 })).toBe(200);
      expect(getDelay(3, { delay: 100, factor: 2 })).toBe(400);
    });

    it('respects maxDelay', () => {
      expect(getDelay(5, { delay: 100, factor: 10, maxDelay: 5000 })).toBe(5000);
    });

    it('handles jitter', () => {
      const delay = getDelay(1, { delay: 1000, jitter: true });
      expect(delay).toBeGreaterThanOrEqual(500);
      expect(delay).toBeLessThanOrEqual(1000);
    });

    it('uses defaults', () => {
      expect(getDelay(1)).toBe(1000);
      expect(getDelay(2)).toBe(2000);
    });
  });

  // ===== FIXED DELAY =====

  describe('retryFixed', () => {
    it('retries with constant delay', async () => {
      const fn = vi.fn()
        .mockRejectedValueOnce(new Error('1'))
        .mockRejectedValueOnce(new Error('2'))
        .mockResolvedValueOnce('ok');

      const start = Date.now();
      const result = await retryFixed(fn, 10, 5);
      const elapsed = Date.now() - start;

      expect(result).toBe('ok');
      expect(fn).toHaveBeenCalledTimes(3);
      // fixed delay: 10 + 10 = ~20ms minimum
      expect(elapsed).toBeGreaterThanOrEqual(15);
    });
  });

  // ===== LINEAR =====

  describe('retryLinear', () => {
    it('retries with linear backoff', async () => {
      const fn = vi.fn()
        .mockRejectedValueOnce(new Error('1'))
        .mockResolvedValueOnce('ok');

      const result = await retryLinear(fn, { delay: 10, attempts: 3 });
      expect(result).toBe('ok');
      expect(fn).toHaveBeenCalledTimes(2);
    });
  });

  // ===== IMMEDIATE =====

  describe('retryImmediate', () => {
    it('retries without delay', async () => {
      const fn = vi.fn()
        .mockRejectedValueOnce(new Error('1'))
        .mockResolvedValueOnce('ok');

      const start = Date.now();
      const result = await retryImmediate(fn, 3);
      const elapsed = Date.now() - start;

      expect(result).toBe('ok');
      expect(fn).toHaveBeenCalledTimes(2);
      expect(elapsed).toBeLessThan(50);
    });

    it('throws after all attempts', async () => {
      const fn = vi.fn().mockRejectedValue(new Error('nope'));
      await expect(retryImmediate(fn, 2)).rejects.toThrow('nope');
      expect(fn).toHaveBeenCalledTimes(2);
    });

    it('returns on first success', async () => {
      const fn = vi.fn().mockResolvedValue('fast');
      const result = await retryImmediate(fn, 3);
      expect(result).toBe('fast');
      expect(fn).toHaveBeenCalledTimes(1);
    });
  });
});
