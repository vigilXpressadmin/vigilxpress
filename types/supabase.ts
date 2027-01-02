export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];
export interface Profile { id: string; full_name: string; phone: string | null; avatar_path: string | null; created_at: string; updated_at: string; account_status?: string; account_status_reason?: string | null; account_status_updated_at?: string; account_status_updated_by?: string | null; }
export interface Merchant { id: string; owner_id: string; business_name: string; approval_status: 'pending'|'approved'|'rejected'|'suspended'; created_at: string; updated_at: string; }
export interface Store { id: string; merchant_id: string; slug: string; name: string; category: string; description: string; is_open: boolean; is_approved: boolean; created_at: string; updated_at: string; }
export interface Product { id: string; store_id: string; category_id: string | null; name: string; description: string; price_kobo: number; image_path: string | null; is_available: boolean; is_approved: boolean; created_at: string; updated_at: string; }
export interface OrderGroup { id: string; customer_id: string; status: string; idempotency_key: string; delivery_address: Json; payable_kobo: number; currency: string; created_at: string; updated_at: string; }
export interface Order { id: string; order_group_id: string; merchant_id: string; store_id: string; status: string; subtotal_kobo: number; merchant_allocation_kobo: number; created_at: string; updated_at: string; }
export interface Payment { id: string; order_group_id: string; provider: string; reference: string; access_code: string | null; amount_kobo: number; currency: string; status: string; idempotency_key: string; verified_at: string | null; created_at: string; updated_at: string; }
export interface OrderChatMessage { id: string; order_group_id: string; sender_id: string; body: string; created_at: string; }

type Table<
  Row extends Record<string, unknown>,
  Insert extends Record<string, unknown> = Partial<Row>,
  Update extends Record<string, unknown> = Partial<Row>,
> = {
  Row: Row;
  Insert: Insert;
  Update: Update;
  Relationships: [];
};

export interface Database {
  public: {
    Tables: {
      payments: Table<Payment & { method: string } & Record<string, unknown>>;
      orders: Table<Order & Record<string, unknown>>;
      order_items: Table<{
        id: string;
        order_id: string;
        product_id: string;
        name_snapshot: string;
        unit_price_kobo: number;
        quantity: number;
        total_kobo: number;
        created_at: string;
      } & Record<string, unknown>>;
      order_chat_messages: Table<
        OrderChatMessage & Record<string, unknown>,
        {
          order_group_id: string;
          sender_id: string;
          body: string;
        } & Partial<Pick<OrderChatMessage, 'id' | 'created_at'>> & Record<string, unknown>,
        never
      >;
      stores: Table<Store & { is_demo: boolean } & Record<string, unknown>>;
      merchants: Table<Merchant & { is_demo: boolean } & Record<string, unknown>>;
      products: Table<Product & { is_demo: boolean } & Record<string, unknown>>;
      financial_settings: Table<{ key: string; value: Json; updated_at: string } & Record<string, unknown>>;
      delivery_zones: Table<{
        id: string;
        distance_band: string | null;
        fee_min_naira: number | null;
        fee_max_naira: number | null;
        fee_kobo: number;
        is_active: boolean;
      } & Record<string, unknown>>;
      order_groups: Table<OrderGroup & {
        delivery_fee_kobo: number;
        service_fee_kobo: number;
      } & Record<string, unknown>>;
      user_roles: Table<{ user_id: string; role: string; status?: string; status_reason?: string | null; status_updated_at?: string; status_updated_by?: string | null } & Record<string, unknown>>;
      profiles: Table<Profile & { email?: string | null; avatar_url?: string | null; requested_role?: string; approval_status?: string } & Record<string, unknown>>;
      riders: Table<{ id: string; user_id: string; approval_status: string; is_online: boolean; service_area_id?: string | null } & Record<string, unknown>>;
      delivery_jobs: Table<{ id: string; order_group_id: string; status: string; delivery_zone_id?: string | null; delivery_fee_kobo?: number } & Record<string, unknown>>;
      delivery_assignments: Table<{ id: string; delivery_job_id: string; rider_id: string; status: string } & Record<string, unknown>>;
      rider_bank_accounts: Table<{
        rider_id: string;
        bank_name: string;
        bank_code: string | null;
        account_number: string;
        account_name: string;
        created_at: string;
        updated_at: string;
      } & Record<string, unknown>>;
      rider_documents: Table<{
        id: string;
        rider_id: string;
        type: string;
        storage_path: string;
        status: string;
        created_at: string;
      } & Record<string, unknown>>;
    };
    Views: { [_ in never]: never };
    Functions: {
      consume_api_rate_limit: {
        Args: { p_bucket: string; p_limit: number; p_window_seconds: number };
        Returns: boolean;
      };
      create_checkout_order: {
        Args: {
          p_customer_id: string;
          p_address: Json;
          p_items: Json;
          p_distance_band: string;
        };
        Returns: {
          order_group_id: string;
          payment_id: string;
          reference: string;
          amount_kobo: number;
          currency: string;
          delivery_fee_kobo: number;
          service_fee_kobo: number;
        }[];
      };
      mark_payment_success: {
        Args: {
          p_reference: string;
          p_amount_kobo: number;
          p_currency: string;
          p_provider_event_id: string | null;
          p_payload: Json;
        };
        Returns: Json;
      };
      customer_get_delivery_pin: {
        Args: { p_order_group_id: string; p_customer_id: string };
        Returns: string | null;
      };
      current_user_usable_roles: {
        Args: Record<PropertyKey, never>;
        Returns: string[];
      };
      set_rider_availability: {
        Args: { p_is_online: boolean };
        Returns: boolean;
      };
      admin_set_role_status: {
        Args: { p_target_user: string; p_role: string; p_status: string; p_reason: string };
        Returns: undefined;
      };
      admin_set_account_status: {
        Args: { p_target_user: string; p_status: string; p_reason: string };
        Returns: undefined;
      };
      admin_review_partner_application: {
        Args: { p_application_id: string; p_decision: string; p_reason: string };
        Returns: undefined;
      };
      submit_rider_onboarding: {
        Args: {
          p_full_name: string;
          p_phone: string;
          p_town: string;
          p_plate_number: string;
          p_bank_name: string;
          p_bank_code: string | null;
          p_account_number: string;
          p_account_name: string;
          p_documents: Json;
        };
        Returns: Json;
      };
      accept_delivery_offer: {
        Args: { p_delivery_job_id: string };
        Returns: { id: string; delivery_job_id: string; rider_id: string; status: string; offered_at: string; responded_at: string | null };
      };
      decline_delivery_offer: {
        Args: { p_delivery_job_id: string };
        Returns: { id: string; delivery_job_id: string; rider_id: string; status: string; offered_at: string; responded_at: string | null };
      };
      transition_order: {
        Args: { p_order_id: string; p_to_status: string; p_metadata?: Json };
        Returns: Order;
      };
      verify_delivery_pin: {
        Args: { p_order_id: string; p_pin: string };
        Returns: Json;
      };
      admin_assign_rider: {
        Args: { p_order_id: string; p_rider_id: string };
        Returns: { id: string; delivery_job_id: string; rider_id: string; status: string; offered_at: string; responded_at: string | null };
      };
      admin_set_rider_status: {
        Args: { p_rider_id: string; p_status: string; p_reason: string };
        Returns: undefined;
      };
      admin_mark_paid_by_transfer: {
        Args: { p_order_id: string; p_reference: string; p_note: string };
        Returns: string;
      };
      rider_get_earnings: {
        Args: Record<PropertyKey, never>;
        Returns: { id: string; order_id: string | null; amount_kobo: number; currency: string; created_at: string }[];
      };
      rider_get_delivery_offer_summary: {
        Args: { p_delivery_job_id: string };
        Returns: {
          feeKobo: number;
          distance: string;
          pickupName: string;
          pickupArea: string;
          dropoffArea: string;
        };
      };
      rider_get_delivery_contacts: {
        Args: { p_delivery_job_id: string };
        Returns: {
          customer: { name: string | null; phone: string | null };
          merchants: { name: string; phone: string | null; whatsapp: string | null }[];
        };
      };
      update_rider_location: {
        Args: { p_latitude: number; p_longitude: number };
        Returns: string | null;
      };
    };
    Enums: { [_ in never]: never };
    CompositeTypes: { [_ in never]: never };
  };
}
