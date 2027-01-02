'use client';

import { useEffect, useState, useMemo, useCallback } from 'react';
import type { CartItem } from '@/lib/types';

const KEY = 'vigilxpress-cart-v1';

interface PricingSettings {
  deliveryFeeKobo: number;
  serviceFeeKobo: number;
}

let pricingRequest: Promise<PricingSettings> | undefined;

function loadPricingSettings() {
  if (!pricingRequest) {
    pricingRequest = fetch('/api/pricing-settings')
      .then(async (response) => {
        const result = await response.json() as PricingSettings | { error?: string };
        if (!response.ok || !('deliveryFeeKobo' in result) || !('serviceFeeKobo' in result)) {
          throw new Error('error' in result ? result.error : 'Pricing settings are unavailable.');
        }
        return result;
      })
      .catch((error: unknown) => {
        pricingRequest = undefined;
        throw error;
      });
  }
  return pricingRequest;
}

// In-memory singleton state
let globalCart: CartItem[] = [];
let isInitialized = false;
const listeners = new Set<() => void>();

function notify() {
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(KEY, JSON.stringify(globalCart));
    } catch {
      // LocalStorage quota or access denied fallback
    }
  }
  listeners.forEach((listener) => listener());
}

function initCartOnce() {
  if (isInitialized || typeof window === 'undefined') return;
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        globalCart = parsed;
      }
    }
  } catch {
    globalCart = [];
  }
  isInitialized = true;
}

export interface MerchantGroup {
  merchantId: string;
  merchantName: string;
  items: CartItem[];
  groupSubtotalKobo: number;
}

export interface UseCartReturn {
  items: CartItem[];
  itemCount: number;
  subtotalKobo: number;
  estimatedDeliveryFeeKobo: number;
  serviceFeeKobo: number;
  pricingLoading: boolean;
  pricingError: string | null;
  retryPricing: () => void;
  totalKobo: number;
  merchantGroups: MerchantGroup[];
  addItem: (item: CartItem) => void;
  updateQty: (productId: string, qty: number) => void;
  removeItem: (productId: string) => void;
  clear: () => void;
}

export function useCart(): UseCartReturn {
  const [, setTick] = useState(0);
  const [pricing, setPricing] = useState<PricingSettings | null>(null);
  const [pricingLoading, setPricingLoading] = useState(true);
  const [pricingError, setPricingError] = useState<string | null>(null);

  const retryPricing = useCallback(() => {
    setPricing(null);
    setPricingLoading(true);
    setPricingError(null);
    loadPricingSettings()
      .then((result) => setPricing(result))
      .catch(() => setPricingError('Current fees could not be loaded. Please try again.'))
      .finally(() => setPricingLoading(false));
  }, []);

  useEffect(() => {
    initCartOnce();
    let active = true;
    loadPricingSettings()
      .then((result) => {
        if (active) {
          setPricing(result);
          setPricingError(null);
        }
      })
      .catch(() => {
        if (active) setPricingError('Current fees could not be loaded. Please try again.');
      })
      .finally(() => {
        if (active) setPricingLoading(false);
      });

    const handleUpdate = () => setTick((t) => t + 1);
    listeners.add(handleUpdate);

    // Sync across browser tabs
    const handleStorage = (e: StorageEvent) => {
      if (e.key === KEY) {
        try {
          globalCart = e.newValue ? JSON.parse(e.newValue) : [];
          handleUpdate();
        } catch {
          // ignore parsing error
        }
      }
    };
    window.addEventListener('storage', handleStorage);
    handleUpdate();

    return () => {
      active = false;
      listeners.delete(handleUpdate);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  const addItem = useCallback((item: CartItem) => {
    const existingIndex = globalCart.findIndex((i) => i.productId === item.productId);
    if (existingIndex > -1) {
      globalCart = globalCart.map((it, idx) =>
        idx === existingIndex ? { ...it, qty: it.qty + (item.qty || 1) } : it
      );
    } else {
      globalCart = [...globalCart, { ...item, qty: Math.max(1, item.qty || 1) }];
    }
    notify();
  }, []);

  const updateQty = useCallback((productId: string, qty: number) => {
    if (qty <= 0) {
      globalCart = globalCart.filter((i) => i.productId !== productId);
    } else {
      globalCart = globalCart.map((i) =>
        i.productId === productId ? { ...i, qty } : i
      );
    }
    notify();
  }, []);

  const removeItem = useCallback((productId: string) => {
    globalCart = globalCart.filter((i) => i.productId !== productId);
    notify();
  }, []);

  const clear = useCallback(() => {
    globalCart = [];
    notify();
  }, []);

  const items = globalCart;

  const itemCount = useMemo(
    () => items.reduce((sum, item) => sum + (item.qty || 0), 0),
    [items]
  );

  const subtotalKobo = useMemo(
    () => items.reduce((sum, item) => sum + (item.priceKobo || 0) * (item.qty || 1), 0),
    [items]
  );

  const merchantGroups = useMemo<MerchantGroup[]>(() => {
    const groupMap: Record<string, MerchantGroup> = {};
    for (const item of items) {
      const key = item.merchantId;
      if (!groupMap[key]) {
        groupMap[key] = {
          merchantId: item.merchantId,
          merchantName: item.merchantName || 'Verified Merchant',
          items: [],
          groupSubtotalKobo: 0,
        };
      }
      groupMap[key].items.push(item);
      groupMap[key].groupSubtotalKobo += (item.priceKobo || 0) * (item.qty || 1);
    }
    return Object.values(groupMap);
  }, [items]);

  const estimatedDeliveryFeeKobo = useMemo(() => {
    if (items.length === 0 || !pricing) return 0;
    return pricing.deliveryFeeKobo;
  }, [items.length, pricing]);

  const serviceFeeKobo = useMemo(() => {
    return items.length > 0 && pricing ? pricing.serviceFeeKobo : 0;
  }, [items.length, pricing]);

  const totalKobo = useMemo(() => {
    if (items.length === 0) return 0;
    return subtotalKobo + estimatedDeliveryFeeKobo + serviceFeeKobo;
  }, [items.length, subtotalKobo, estimatedDeliveryFeeKobo, serviceFeeKobo]);

  return {
    items,
    itemCount,
    subtotalKobo,
    estimatedDeliveryFeeKobo,
    serviceFeeKobo,
    pricingLoading,
    pricingError,
    retryPricing,
    totalKobo,
    merchantGroups,
    addItem,
    updateQty,
    removeItem,
    clear,
  };
}
