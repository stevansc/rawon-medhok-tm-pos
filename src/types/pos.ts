export type UserRole = "admin" | "cashier" | "employee";

export interface StaffUser {
  id: string;
  username: string;
  display_name: string;
  role: UserRole;
  branch_name: string | null;
  email?: string;
}

export interface ManagedStaffUser {
  id: string;
  legacy_id?: number;
  username: string;
  display_name: string;
  role: UserRole;
  branch_name: string | null;
  is_active: boolean;
  migrated: boolean;
  visible_password?: string | null;
}

export interface Branch {
  name: string;
  tax_rate: number;
  color_theme: string;
  address?: string | null;
  phone?: string | null;
  receipt_footer?: string | null;
}

export interface Ingredient {
  id: number;
  name: string;
  stock_qty: number;
  unit: string;
  branch_name: string;
  sort_order?: number;
  min_stock_threshold: number;
  default_unit_cost?: number;
  updated_at?: string;
}

export interface RecipeIngredientRow {
  id?: number;
  ingredient_id: number;
  required_qty: number;
  ingredient_name?: string;
  stock_qty?: number;
  unit?: string;
  min_stock_threshold?: number;
}

export interface MenuItem {
  id: number;
  name: string;
  description: string | null;
  cost?: number;
  price_normal: number;
  price_gofood: number | null;
  price_grabfood: number | null;
  price_shopee: number | null;
  category: string;
  image_url: string | null;
  is_available: boolean;
  is_bestseller?: boolean;
  parent_menu_id?: number | null;
  variant_label?: string | null;
  branch_name: string;
  addons: string[] | null;
  sort_order: number;
  stock_count: number | null;
  ingredients?: RecipeIngredientRow[];
}

export type OrderType = "dine-in" | "takeaway" | "GoFood" | "GrabFood" | "ShopeeFood";
export type ServiceMode = "counter" | "table";
export type PaymentMethod = "Tunai" | "QRIS" | "Transfer Bank" | "GoFood" | "GrabFood" | "ShopeeFood";
export type OrderStatus = "cooking" | "on_table" | "completed" | "discounted" | "merged" | "cancelled";

export interface OrderItem {
  id: number;
  order_id: number;
  menu_item_id: number;
  quantity: number;
  special_notes: string | null;
  status: string;
  unit_price: number;
  unit_cost: number;
  batch_number: number;
  added_at: string;
  added_by: string | null;
  void_reason: string | null;
  voided_by: string | null;
  voided_at: string | null;
  refunded_qty: number;
  kitchen_printed: boolean;
  menu_item?: {
    id: number;
    name: string;
    category: string;
    price_normal: number;
  } | null;
}

export interface Order {
  id: number;
  branch_name: string;
  table_number: number;
  customer_name: string;
  phone_number: string;
  order_type: string;
  service_mode: ServiceMode;
  is_open_bill: boolean;
  status: OrderStatus;
  total_amount: number;
  tax_amount: number;
  discount_amount: number;
  discount_reason: string | null;
  refund_amount: number;
  payment_method: string | null;
  cash_received: number | null;
  cash_change: number | null;
  cashier_name: string | null;
  shift_id: number | null;
  daily_order_number: number | null;
  bill_printed_at: string | null;
  notes: string | null;
  created_at: string;
  cooked_at: string | null;
  served_at: string | null;
  paid_at: string | null;
  items: OrderItem[];
}

export interface OrderEvent {
  id: number;
  order_id: number;
  daily_order_number?: number | null;
  branch_name: string;
  event_type: string;
  actor_username: string;
  actor_role: string;
  amount_delta: number;
  reason: string | null;
  details: Record<string, unknown>;
  created_at: string;
}

export interface StockAdjustment {
  id: number;
  ingredient_id: number;
  branch_name: string;
  delta_qty: number;
  before_qty: number;
  after_qty: number;
  reason: string;
  note: string | null;
  unit_cost?: number | null;
  total_cost?: number;
  actor_username: string;
  created_at: string;
  ingredients?: { name: string; unit: string } | null;
}

export type ExpenseCategory =
  | "bahan_baku"
  | "kemasan"
  | "gaji"
  | "utilitas"
  | "peralatan"
  | "operasional"
  | "lainnya";

export interface ExpensePreset {
  id: number;
  name: string;
  category: Exclude<ExpenseCategory, "bahan_baku">;
  default_amount: number;
  sort_order: number;
  is_active: boolean;
  created_at?: string;
}

export interface ExpenseRecord {
  id: number;
  branch_name: string;
  expense_date: string;
  category: ExpenseCategory;
  item_name: string;
  quantity: number | null;
  unit: string | null;
  unit_cost: number | null;
  amount: number;
  note: string | null;
  stock_adjustment_id: number | null;
  actor_username: string;
  created_at: string;
}

export interface CashShift {
  id: number;
  branch_name: string;
  cashier_id: string | null;
  cashier_name: string;
  opened_at: string;
  closed_at: string | null;
  opening_cash: number;
  expected_cash: number | null;
  actual_cash: number | null;
  cash_difference: number | null;
  total_cash_sales: number;
  total_qris_sales: number;
  total_transfer_sales: number;
  total_online_sales?: number;
  total_refunds: number;
  notes: string | null;
  status: "open" | "closed";
}

export interface Promotion {
  id: number;
  title: string;
  description: string | null;
  image_url: string | null;
  branch_name: string | null;
  is_active: boolean;
  created_at: string;
}

export interface CartEntry {
  id: string;
  item: MenuItem;
  quantity: number;
  selectedAddons: string[];
  notes: string;
}

export interface AdminAnalytics {
  summary: {
    gross_sales: number;
    total_discounts: number;
    total_refunds: number;
    net_sales: number;
    total_cogs: number;
    gross_profit: number;
    margin_pct: number;
    operating_expenses: number;
    raw_material_spend: number;
    total_expenses: number;
    operating_expense_count: number;
    raw_material_count: number;
    net_profit: number;
    net_margin_pct: number;
    cash_flow_net: number;
    order_count: number;
    avg_order_value: number;
    void_count: number;
    refund_count: number;
  };
  daily_trend: Array<{
    date: string;
    orders: number;
    revenue: number;
    profit: number;
    operating_expenses?: number;
    raw_material_spend?: number;
    net_profit?: number;
    cash_flow?: number;
  }>;
  expenses_by_category?: Array<{
    category: ExpenseCategory;
    count: number;
    total: number;
  }>;
  by_channel: Array<{
    channel: string;
    orders: number;
    revenue: number;
    profit: number;
  }>;
  by_payment: Array<{
    method: string;
    orders: number;
    revenue: number;
  }>;
  by_hour: Array<{
    hour: number;
    orders: number;
    revenue: number;
  }>;
  dish_performance: Array<{
    id: number;
    name: string;
    category: string;
    branch_name: string;
    qty_sold: number;
    revenue: number;
    cogs: number;
    profit: number;
    margin_pct: number;
  }>;
  low_stock_alerts: Array<{
    id: number;
    name: string;
    branch_name: string;
    stock_qty: number;
    unit: string;
    min_stock_threshold: number;
  }>;
  recent_events: OrderEvent[];
  range: {
    start_date: string;
    end_date: string;
    branch_name: string | null;
  };
}

export const FALLBACK_IMAGE_URL = "/menu/rawon-daging.jpg";
