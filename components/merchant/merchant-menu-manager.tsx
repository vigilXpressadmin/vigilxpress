'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ImagePlus, Pencil, Plus, Trash2, UtensilsCrossed, UploadCloud } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { useToast } from '@/components/ui/toast';
import { formatKobo } from '@/lib/shared/money';
import { koboToNairaInput } from '@/lib/merchant/order-rules';
import { compressProductImage } from '@/lib/merchant/image-compress';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  Sheet,
  Skeleton,
  Toggle,
} from '@/components/ui/design-system';

interface CategoryRow {
  id: string;
  name: string;
  slug: string;
}

interface ProductRow {
  id: string;
  store_id: string;
  merchant_id: string;
  category_id: string | null;
  name: string;
  description: string;
  price_kobo: number;
  image_path: string | null;
  is_available: boolean;
  is_approved: boolean;
  is_demo: boolean;
}

function getPublicImageUrl(imagePath: string | null): string | null {
  if (!imagePath) return null;
  if (imagePath.startsWith('http://') || imagePath.startsWith('https://')) return imagePath;
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  if (!base) return null;
  return `${base}/storage/v1/object/public/product-images/${imagePath.replace(/^\/+/, '')}`;
}

function formatKb(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.round(bytes / 1024)} KB`;
}

export function MerchantMenuManager() {
  const { showToast } = useToast();
  const [categories, setCategories] = useState<CategoryRow[]>([]);
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [merchantId, setMerchantId] = useState<string | null>(null);
  const [memberRole, setMemberRole] = useState<'owner' | 'staff'>('owner');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  // Add / Edit sheet
  const [sheetOpen, setSheetOpen] = useState(false);
  const [editing, setEditing] = useState<ProductRow | null>(null);
  const [name, setName] = useState('');
  const [priceNaira, setPriceNaira] = useState('');
  const [description, setDescription] = useState('');
  const [categoryId, setCategoryId] = useState<string>('');
  const [isAvailable, setIsAvailable] = useState(true);
  const [imagePath, setImagePath] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadInfo, setUploadInfo] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const isOwner = memberRole === 'owner';

  const loadMenu = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/merchant/products', { cache: 'no-store' });
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error || 'Could not load your menu.');
        return;
      }
      setCategories(json.categories || []);
      setProducts(json.products || []);
      setMerchantId(json.merchant?.id || null);
      setMemberRole(json.memberRole || 'owner');
    } catch {
      setError('Could not reach the server. Check your internet and try again.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMenu();
  }, [loadMenu]);

  const categoryMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c.name])),
    [categories]
  );

  const filteredProducts = useMemo(() => {
    if (selectedCategoryId === 'all') return products;
    if (selectedCategoryId === 'uncategorized') return products.filter((p) => !p.category_id);
    return products.filter((p) => p.category_id === selectedCategoryId);
  }, [products, selectedCategoryId]);

  const activeCategories = useMemo(() => {
    const usedIds = new Set(products.map((p) => p.category_id).filter(Boolean) as string[]);
    return categories.filter((c) => usedIds.has(c.id));
  }, [categories, products]);

  const openAddSheet = () => {
    setEditing(null);
    setName('');
    setPriceNaira('');
    setDescription('');
    setCategoryId(categories[0]?.id || '');
    setIsAvailable(true);
    setImagePath(null);
    setUploadProgress(0);
    setUploadInfo(null);
    setSheetOpen(true);
  };

  const openEditSheet = (product: ProductRow) => {
    setEditing(product);
    setName(product.name);
    setPriceNaira(koboToNairaInput(product.price_kobo));
    setDescription(product.description || '');
    setCategoryId(product.category_id || '');
    setIsAvailable(product.is_available);
    setImagePath(product.image_path);
    setUploadProgress(0);
    setUploadInfo(null);
    setSheetOpen(true);
  };

  // Safe optimistic Sold out toggle (reverts automatically if server rejects)
  const handleToggleSoldOut = async (product: ProductRow) => {
    if (togglingId) return;
    const nextAvailable = !product.is_available;
    setTogglingId(product.id);
    setProducts((prev) =>
      prev.map((p) => (p.id === product.id ? { ...p, is_available: nextAvailable } : p))
    );

    try {
      const res = await fetch(`/api/merchant/products/${product.id}/availability`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isAvailable: nextAvailable }),
      });
      const json = await res.json();
      if (!res.ok) {
        // Revert optimistic update
        setProducts((prev) =>
          prev.map((p) => (p.id === product.id ? { ...p, is_available: product.is_available } : p))
        );
        showToast(json?.error || 'Could not update item status.', 'error');
        return;
      }
      showToast(
        nextAvailable ? `${product.name} is back in stock.` : `${product.name} marked sold out.`,
        'success'
      );
    } catch {
      setProducts((prev) =>
        prev.map((p) => (p.id === product.id ? { ...p, is_available: product.is_available } : p))
      );
      showToast('Lost connection. Change was not saved.', 'error');
    } finally {
      setTogglingId(null);
    }
  };

  // Client-side compress to ~300 KB and upload to Supabase Storage with real XHR progress bar
  const handlePhotoSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !merchantId) return;
    setUploading(true);
    setUploadProgress(10);
    setUploadInfo('Compressing photo…');

    try {
      const compressed = await compressProductImage(file);
      setUploadInfo(`${formatKb(compressed.originalBytes)} → ${formatKb(compressed.compressedBytes)}`);
      setUploadProgress(30);

      const supabase = createClient();
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token;
      const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
      const anonKey = (
        process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
      )?.trim();

      if (!accessToken || !supabaseUrl || !anonKey) {
        throw new Error('Sign in again to upload product photos.');
      }

      const objectPath = `${merchantId}/${crypto.randomUUID()}.${compressed.extension}`;
      const uploadUrl = `${supabaseUrl}/storage/v1/object/product-images/${objectPath}`;

      await new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', uploadUrl, true);
        xhr.setRequestHeader('Authorization', `Bearer ${accessToken}`);
        xhr.setRequestHeader('apikey', anonKey);
        xhr.setRequestHeader('Content-Type', compressed.contentType);
        xhr.setRequestHeader('x-upsert', 'true');

        xhr.upload.onprogress = (evt) => {
          if (evt.lengthComputable) {
            const pct = Math.min(98, 30 + Math.round((evt.loaded / evt.total) * 68));
            setUploadProgress(pct);
          }
        };
        xhr.onload = () => {
          if (xhr.status >= 200 && xhr.status < 300) {
            resolve();
          } else {
            reject(new Error('Upload rejected. Check your permissions and try again.'));
          }
        };
        xhr.onerror = () => reject(new Error('Network error during photo upload.'));
        xhr.send(compressed.blob);
      });

      setImagePath(objectPath);
      setUploadProgress(100);
      showToast('Photo uploaded.', 'success');
    } catch (err) {
      setUploadProgress(0);
      setUploadInfo(null);
      showToast(err instanceof Error ? err.message : 'Photo upload failed.', 'error');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || uploading) return;
    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        priceNaira: priceNaira.trim(),
        description: description.trim(),
        categoryId: categoryId || null,
        imagePath,
        isAvailable,
      };
      const url = editing ? `/api/merchant/products/${editing.id}` : '/api/merchant/products';
      const method = editing ? 'PATCH' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        showToast(json?.error || 'Could not save product.', 'error');
        return;
      }

      if (editing) {
        setProducts((prev) => prev.map((p) => (p.id === editing.id ? json.product : p)));
        showToast('Item updated. Existing orders keep their original price.', 'success');
      } else {
        setProducts((prev) => [json.product, ...prev]);
        showToast('Item added to your menu.', 'success');
      }
      setSheetOpen(false);
    } catch {
      showToast('Lost connection. Could not save item.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (product: ProductRow) => {
    if (deletingId) return;
    setDeletingId(product.id);
    try {
      const res = await fetch(`/api/merchant/products/${product.id}`, { method: 'DELETE' });
      const json = await res.json();
      if (!res.ok) {
        showToast(json?.error || 'Could not delete item.', 'error');
        return;
      }
      setProducts((prev) => prev.filter((p) => p.id !== product.id));
      showToast(`${product.name} removed.`, 'info');
    } catch {
      showToast('Lost connection. Item was not deleted.', 'error');
    } finally {
      setDeletingId(null);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-12 w-48" />
        <Skeleton className="h-24 w-full rounded-2xl" />
        <Skeleton className="h-24 w-full rounded-2xl" />
        <Skeleton className="h-24 w-full rounded-2xl" />
      </div>
    );
  }

  if (error) {
    return <ErrorState title="Menu unavailable" description={error} onRetry={loadMenu} />;
  }

  const previewUrl = getPublicImageUrl(imagePath);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-ink tracking-tight">Menu</h1>
          <p className="mt-1 text-sm text-neutral-600">
            {isOwner
              ? 'Manage dishes, prices, photos, and quick sold-out switches.'
              : 'Staff view: switch items between In stock and Sold out.'}
          </p>
        </div>

        {isOwner && (
          <Button type="button" onClick={openAddSheet} className="w-full sm:w-auto">
            <Plus size={18} />
            Add item
          </Button>
        )}
      </div>

      {/* Category filter chips */}
      {products.length > 0 && (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setSelectedCategoryId('all')}
            aria-pressed={selectedCategoryId === 'all'}
            className={`min-h-12 max-w-full rounded-full px-3 py-2 text-left text-xs font-bold border transition ${
              selectedCategoryId === 'all'
                ? 'bg-ink text-white border-ink'
                : 'bg-white text-neutral-700 border-line hover:bg-soft'
            }`}
          >
            All ({products.length})
          </button>
          {activeCategories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setSelectedCategoryId(cat.id)}
              aria-pressed={selectedCategoryId === cat.id}
              className={`min-h-12 max-w-full rounded-full px-3 py-2 text-left text-xs font-bold border transition ${
                selectedCategoryId === cat.id
                  ? 'bg-ink text-white border-ink'
                  : 'bg-white text-neutral-700 border-line hover:bg-soft'
              }`}
            >
              <span className="break-words">{cat.name}</span>
              <span aria-hidden="true"> ({products.filter((p) => p.category_id === cat.id).length})</span>
            </button>
          ))}
        </div>
      )}

      {filteredProducts.length === 0 ? (
        <EmptyState
          title="No menu items yet"
          description={
            isOwner
              ? 'Add your first meal or product so customers can start ordering.'
              : 'The store owner has not added any items yet.'
          }
          action={
            isOwner ? (
              <Button type="button" onClick={openAddSheet}>
                <Plus size={18} />
                Add your first item
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="space-y-3">
          {filteredProducts.map((product) => {
            const imgUrl = getPublicImageUrl(product.image_path);
            const catName = product.category_id ? categoryMap.get(product.category_id) : null;
            return (
              <Card
                key={product.id}
                className={`p-4 flex flex-col sm:flex-row sm:items-center gap-4 ${
                  product.is_available ? '' : 'opacity-75 bg-neutral-50'
                }`}
              >
                <div className="flex items-center gap-3.5 min-w-0 flex-1">
                  <div className="h-16 w-16 shrink-0 overflow-hidden rounded-xl border border-line bg-soft grid place-items-center">
                    {imgUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={imgUrl}
                        alt={product.name}
                        className="h-full w-full object-cover"
                        loading="lazy"
                      />
                    ) : (
                      <UtensilsCrossed size={22} className="text-neutral-400" />
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="text-base font-extrabold text-ink truncate">{product.name}</h2>
                      {!product.is_available && (
                        <span className="rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-bold text-red-800">
                          Sold out
                        </span>
                      )}
                    </div>
                    <p className="text-sm font-bold text-brand-700">{formatKobo(product.price_kobo)}</p>
                    {catName && <p className="text-xs text-neutral-500">{catName}</p>}
                  </div>
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-3 border-t sm:border-t-0 border-line pt-3 sm:pt-0">
                  <div className="flex items-center gap-2.5">
                    <span className="text-xs font-bold text-neutral-600">
                      {product.is_available ? 'In stock' : 'Sold out'}
                    </span>
                    <Toggle
                      checked={product.is_available}
                      onChange={() => handleToggleSoldOut(product)}
                      disabled={togglingId === product.id}
                      label={`Toggle availability for ${product.name}`}
                    />
                  </div>

                  {isOwner && (
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        variant="secondary"
                        className="!min-h-12 !w-12 !px-0"
                        aria-label={`Edit ${product.name}`}
                        onClick={() => openEditSheet(product)}
                      >
                        <Pencil size={16} />
                      </Button>
                      <Button
                        type="button"
                        variant="quiet"
                        className="!min-h-12 !w-12 !px-0 text-red-700 hover:bg-red-50"
                        disabled={deletingId === product.id}
                        aria-label={`Delete ${product.name}`}
                        onClick={() => handleDelete(product)}
                      >
                        <Trash2 size={16} />
                      </Button>
                    </div>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Add / Edit Product Sheet (owner only) */}
      <Sheet
        open={sheetOpen}
        title={editing ? 'Edit item' : 'Add item'}
        onClose={() => setSheetOpen(false)}
      >
        <form onSubmit={handleSave} className="space-y-4">
          {/* Photo upload */}
          <div className="space-y-2">
            <span className="block text-xs font-bold text-neutral-700">Photo (auto-compressed to ~300 KB)</span>
            <div className="flex items-center gap-3">
              <div className="h-20 w-20 shrink-0 overflow-hidden rounded-xl border border-line bg-soft grid place-items-center">
                {previewUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={previewUrl} alt="Product preview" className="h-full w-full object-cover" />
                ) : (
                  <ImagePlus size={24} className="text-neutral-400" />
                )}
              </div>
              <div className="flex-1 space-y-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handlePhotoSelected}
                  className="hidden"
                />
                <Button
                  type="button"
                  variant="secondary"
                  disabled={uploading || !merchantId}
                  className="w-full"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <UploadCloud size={18} />
                  {uploading ? `Uploading ${uploadProgress}%` : previewUrl ? 'Change photo' : 'Upload photo'}
                </Button>
                {uploading && (
                  <div className="h-2 w-full overflow-hidden rounded-full bg-neutral-200">
                    <div
                      className="h-full bg-brand-500 transition-all duration-150"
                      style={{ width: `${uploadProgress}%` }}
                    />
                  </div>
                )}
                {uploadInfo && <p className="text-[11px] font-semibold text-neutral-500">{uploadInfo}</p>}
              </div>
            </div>
          </div>

          <div>
            <label htmlFor="prod-name" className="block text-xs font-bold text-neutral-700 mb-1.5">
              Item name
            </label>
            <input
              id="prod-name"
              type="text"
              required
              minLength={2}
              maxLength={120}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Jollof Rice & Chicken"
              className="input min-h-12 w-full"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="prod-price" className="block text-xs font-bold text-neutral-700 mb-1.5">
                Price (₦ Naira)
              </label>
              <input
                id="prod-price"
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0"
                required
                value={priceNaira}
                onChange={(e) => setPriceNaira(e.target.value)}
                placeholder="3500"
                className="input min-h-12 w-full"
              />
            </div>

            <div>
              <label htmlFor="prod-cat" className="block text-xs font-bold text-neutral-700 mb-1.5">
                Category
              </label>
              <select
                id="prod-cat"
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="input min-h-12 w-full bg-white"
              >
                <option value="">No category</option>
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>{cat.name}</option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="prod-desc" className="block text-xs font-bold text-neutral-700 mb-1.5">
              Description
            </label>
            <textarea
              id="prod-desc"
              rows={3}
              maxLength={500}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Short description of what is included"
              className="input w-full py-2.5"
            />
          </div>

          <div className="flex items-center justify-between rounded-xl border border-line bg-soft/40 p-3">
            <span className="text-sm font-bold text-ink">Available to order now</span>
            <Toggle
              checked={isAvailable}
              onChange={setIsAvailable}
              label="Item available"
            />
          </div>

          {editing && (
            <p className="text-xs text-neutral-500">
              Changing a price only affects new orders. Existing orders keep the price the customer paid.
            </p>
          )}

          <Button type="submit" disabled={saving || uploading} className="w-full">
            {saving ? 'Saving…' : editing ? 'Save changes' : 'Add item to menu'}
          </Button>
        </form>
      </Sheet>
    </div>
  );
}
