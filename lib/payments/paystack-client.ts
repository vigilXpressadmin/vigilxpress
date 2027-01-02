'use client';

export interface PaystackTransactionResult {
  reference: string;
  status?: string;
  trans?: string;
  message?: string;
}

export interface PaystackTriggerOptions {
  accessCode: string;
  reference?: string;
  onSuccess?: (result: PaystackTransactionResult) => void;
  onCancel?: () => void;
  onError?: (error: unknown) => void;
}

declare global {
  interface Window {
    PaystackPop?: {
      setup: (options: Record<string, unknown>) => { openIframe: () => void };
      resumeTransaction?: (
        accessCode: string,
        callbacks?: {
          onSuccess?: (response: unknown) => void;
          onCancel?: () => void;
          onError?: (error: unknown) => void;
        }
      ) => void;
    };
  }
}

export function loadPaystackInline(): Promise<void> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined') return resolve();
    if (window.PaystackPop) return resolve();

    const existingScript = document.querySelector<HTMLScriptElement>('#paystack-inline-js');
    const script = existingScript || document.createElement('script');
    if (!existingScript) {
      script.id = 'paystack-inline-js';
      script.src = 'https://js.paystack.co/v1/inline.js';
      script.async = true;
    }

    let timeoutId: number;
    const finish = (error?: Error) => {
      window.clearTimeout(timeoutId);
      script.removeEventListener('load', handleLoad);
      script.removeEventListener('error', handleError);
      if (error) reject(error);
      else resolve();
    };
    const handleLoad = () => finish();
    const handleError = () => finish(new Error('Unable to load Paystack Inline script'));

    script.addEventListener('load', handleLoad, { once: true });
    script.addEventListener('error', handleError, { once: true });
    timeoutId = window.setTimeout(
      () => finish(new Error('Timed out loading Paystack Inline script')),
      10_000
    );

    if (!existingScript) document.body.appendChild(script);
  });
}

function toTransactionResult(response: unknown, fallbackReference = ''): PaystackTransactionResult {
  if (typeof response !== 'object' || response === null) {
    return { reference: fallbackReference };
  }

  const result: PaystackTransactionResult = {
    reference: 'reference' in response && typeof response.reference === 'string'
      ? response.reference
      : fallbackReference,
  };
  if ('status' in response && typeof response.status === 'string') result.status = response.status;
  if ('trans' in response && typeof response.trans === 'string') result.trans = response.trans;
  if ('message' in response && typeof response.message === 'string') result.message = response.message;
  return result;
}

/**
 * Opens a server-initialized Paystack transaction in the inline popup.
 */
export async function triggerPaystackPayment(options: PaystackTriggerOptions): Promise<void> {
  if (!options.accessCode) throw new Error('Paystack transaction is not initialized');
  const publicKey = process.env.NEXT_PUBLIC_PAYSTACK_PUBLIC_KEY;
  if (!publicKey) throw new Error('Paystack public key is not configured');

  await loadPaystackInline();

  if (!window.PaystackPop) {
    throw new Error('Paystack Inline script failed to initialize');
  }

  const resumeCallbacks = {
    onSuccess: (response: unknown) => options.onSuccess?.(
      toTransactionResult(response, options.reference)
    ),
    onCancel: () => options.onCancel?.(),
    onError: (error: unknown) => options.onError?.(error),
  };

  try {
    const handler = window.PaystackPop.setup({
      key: publicKey,
      access_code: options.accessCode,
      callback: (response: { reference?: string; trans?: string; status?: string }) => {
        const result: PaystackTransactionResult = {
          reference: response.reference || options.reference || '',
          status: response.status || 'success',
          trans: response.trans,
        };
        window.dispatchEvent(
          new CustomEvent('vigilxpress:paystack-popup-success', { detail: result })
        );
        options.onSuccess?.(result);
      },
      onClose: () => {
        window.dispatchEvent(new CustomEvent('vigilxpress:paystack-popup-cancel'));
        options.onCancel?.();
      },
    });
    handler.openIframe();
    return;
  } catch (error) {
    if (typeof window.PaystackPop.resumeTransaction !== 'function') throw error;
    window.PaystackPop.resumeTransaction(options.accessCode, resumeCallbacks);
    return;
  }
}

/**
 * Backward compatibility helper for openPaystackPopup(accessCode)
 */
export async function openPaystackPopup(accessCode: string) {
  return triggerPaystackPayment({ accessCode });
}
