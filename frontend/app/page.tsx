"use client";

import React, { useEffect, useState, useMemo } from "react";
import {
  LayoutDashboard,
  Archive,
  Refrigerator,
  Snowflake,
  UtensilsCrossed,
  ShoppingCart,
  BarChart3,
  StickyNote,
  Search,
  Plus,
  Copy,
  Check,
  Trash2,
  PackagePlus,
  Minus,
  AlertTriangle,
  Leaf,
} from "lucide-react";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

type TabId =
  | "dashboard"
  | "Pantry"
  | "Fridge"
  | "Freezer"
  | "meals"
  | "shopping"
  | "stats"
  | "notes";

interface Item {
  id: string;
  sku: string;
  name: string;
  category: string;
  storage_zone: string;
  quantity: number;
  par_level: number;
  safety_threshold: number;
  unit: string;
  unit_cost: number;
  expiry_date: string | null;
  supplier_name: string;
  notes: string;
  days_left: number | null;
  order_qty?: number;
  estimated_cost?: number;
}

interface DashboardData {
  items: Item[];
  logs: { id: string; item_name: string; action_type: string; delta_qty: number; cost_impact: number; reason: string; created_at: string }[];
  meals: Meal[];
  notes: { id: string; title: string; body: string; tag: string }[];
  stats: {
    total_items: number;
    expiring_soon_count: number;
    expired_count: number;
    shopping_list_count: number;
    total_stock_value: number;
    waste_loss: number;
  };
  expiring_soon: Item[];
  expired: Item[];
  shopping_list: Item[];
  category_counts: Record<string, number>;
}

interface MealIngredient {
  sku: string;
  name: string;
  quantity: number;
  unit: string;
}

interface Meal {
  id: string;
  meal_slot: string;
  title: string;
  ingredients_summary: string;
  servings: number;
  planned_date?: string;
  ingredient_requirements?: MealIngredient[];
}

const NAV_ITEMS: { id: TabId; label: string; icon: React.ElementType }[] = [
  { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { id: "Pantry", label: "Pantry", icon: Archive },
  { id: "Fridge", label: "Fridge", icon: Refrigerator },
  { id: "Freezer", label: "Freezer", icon: Snowflake },
  { id: "meals", label: "Meal Planner", icon: UtensilsCrossed },
  { id: "shopping", label: "Shopping List", icon: ShoppingCart },
  { id: "stats", label: "Statistics", icon: BarChart3 },
  { id: "notes", label: "Notes & Tips", icon: StickyNote },
];

const CAT_COLORS: Record<string, string> = {
  Produce: "#7C9A6E",
  Dairy: "#7FA6C9",
  "Meat & Poultry": "#C97F7F",
  Bakery: "#D9A86C",
  Pantry: "#B59C7E",
  Beverages: "#8FA89B",
};

const getWeekDates = () => {
  const today = new Date();
  const mondayOffset = (today.getDay() + 6) % 7;
  const monday = new Date(today);
  monday.setDate(today.getDate() - mondayOffset);
  return Array.from({ length: 7 }, (_, index) => {
    const day = new Date(monday);
    day.setDate(monday.getDate() + index);
    return day.toISOString().slice(0, 10);
  });
};

export default function StockBiteV2() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [activeTab, setActiveTab] = useState<TabId>("dashboard");
  const [search, setSearch] = useState("");
  const [copiedPO, setCopiedPO] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const [newItemOpen, setNewItemOpen] = useState(false);
  const [isSavingItem, setIsSavingItem] = useState(false);
  const [form, setForm] = useState({
    name: "",
    category: "Produce",
    storage_zone: "Fridge",
    quantity: 5,
    par_level: 10,
    safety_threshold: 3,
    unit: "kg",
    unit_cost: 100,
    expiry_date: "",
    supplier_name: "Local Wholesale",
  });

  const [noteForm, setNoteForm] = useState({ title: "", body: "", tag: "Storage Tip" });
  const [mealFormOpen, setMealFormOpen] = useState(false);
  const [editingMealId, setEditingMealId] = useState<string | null>(null);
  const [mealForm, setMealForm] = useState({
    meal_slot: "Breakfast",
    title: "",
    ingredients_summary: "",
    servings: 1,
    planned_date: new Date().toISOString().slice(0, 10),
    ingredient_sku: "",
    ingredient_quantity: 1,
  });

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2600);
  };

  const loadDashboard = async () => {
    try {
      const res = await fetch(`${API_BASE}/api/dashboard`);
      if (res.ok) setData(await res.json());
    } catch {
      showToast("Backend unreachable");
    }
  };

  useEffect(() => {
    loadDashboard();
    const interval = window.setInterval(loadDashboard, 5000);
    return () => window.clearInterval(interval);
  }, []);

  const handleAdjust = async (
    sku: string,
    delta: number,
    action_type: "RESTOCK" | "USE" | "WASTE",
    reason: string
  ) => {
    const res = await fetch(`${API_BASE}/api/items/adjust`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sku, delta, action_type, reason }),
    });
    if (res.ok) {
      showToast(`${action_type}: ${delta > 0 ? "+" : ""}${delta} updated`);
      loadDashboard();
    } else {
      showToast("Cannot reduce below zero");
    }
  };

  const handleAddItem = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingItem(true);
    const sku = `K-${Math.floor(100 + Math.random() * 900)}`;
    try {
      const res = await fetch(`${API_BASE}/api/items`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, sku, expiry_date: form.expiry_date || null }),
      });
      if (res.ok) {
        setNewItemOpen(false);
        setForm({ ...form, name: "" });
        showToast(`Added ${form.name} to ${form.storage_zone}`);
        loadDashboard();
      } else {
        const error = (await res.json().catch(() => null)) as { detail?: string } | null;
        showToast(error?.detail || "Could not save this item");
      }
    } catch {
      showToast("Backend unreachable on port 8010");
    } finally {
      setIsSavingItem(false);
    }
  };

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteForm.title.trim()) return;
    await fetch(`${API_BASE}/api/notes`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(noteForm),
    });
    setNoteForm({ title: "", body: "", tag: "Storage Tip" });
    showToast("Note saved");
    loadDashboard();
  };

  const resetMealForm = () => {
    setEditingMealId(null);
    setMealForm({
      meal_slot: "Breakfast",
      title: "",
      ingredients_summary: "",
      servings: 1,
      planned_date: new Date().toISOString().slice(0, 10),
      ingredient_sku: "",
      ingredient_quantity: 1,
    });
  };

  const handleSaveMeal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mealForm.title.trim()) return;
    const selectedItem = data?.items.find((item) => item.sku === mealForm.ingredient_sku);
    const ingredient_requirements = selectedItem
      ? [{ sku: selectedItem.sku, name: selectedItem.name, quantity: mealForm.ingredient_quantity, unit: selectedItem.unit }]
      : [];
    const payload = {
      meal_slot: mealForm.meal_slot,
      title: mealForm.title,
      ingredients_summary: mealForm.ingredients_summary,
      servings: mealForm.servings,
      planned_date: mealForm.planned_date,
      ingredient_requirements,
    };
    const url = editingMealId ? `${API_BASE}/api/meals/${editingMealId}` : `${API_BASE}/api/meals`;
    const res = await fetch(url, {
      method: editingMealId ? "PUT" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      setMealFormOpen(false);
      resetMealForm();
      showToast(editingMealId ? "Meal updated" : "Meal added");
      loadDashboard();
    } else {
      showToast("Could not save meal");
    }
  };

  const handleEditMeal = (meal: Meal) => {
    const requirement = meal.ingredient_requirements?.[0];
    setEditingMealId(meal.id);
    setMealForm({
      meal_slot: meal.meal_slot,
      title: meal.title,
      ingredients_summary: meal.ingredients_summary,
      servings: meal.servings,
      planned_date: meal.planned_date || new Date().toISOString().slice(0, 10),
      ingredient_sku: requirement?.sku || "",
      ingredient_quantity: requirement?.quantity || 1,
    });
    setMealFormOpen(true);
  };

  const handleDeleteMeal = async (mealId: string) => {
    const res = await fetch(`${API_BASE}/api/meals/${mealId}`, { method: "DELETE" });
    if (res.ok) {
      showToast("Meal removed");
      loadDashboard();
    } else {
      showToast("Could not delete meal");
    }
  };

  const handleCookMeal = async (meal: Meal) => {
    const res = await fetch(`${API_BASE}/api/meals/${meal.id}/cook`, { method: "POST" });
    if (res.ok) {
      showToast(`${meal.title} marked as cooked`);
      loadDashboard();
    } else {
      const error = (await res.json().catch(() => null)) as { detail?: string } | null;
      showToast(error?.detail || "Not enough inventory");
    }
  };

  const handleAddMissingToShopping = async (requirement: MealIngredient) => {
    const res = await fetch(`${API_BASE}/api/shopping/add/${requirement.sku}`, { method: "POST" });
    if (res.ok) {
      showToast(`${requirement.name} added to Shopping List`);
      loadDashboard();
    }
  };

const handleCopyPO = () => {
    if (!data) return;
    const lines = data.shopping_list.map(
      (i) =>
        `- ${i.name}: Order ${i.order_qty} ${i.unit} (Est. ₹${i.estimated_cost}) [${i.supplier_name}]`
    );
    const total = data.shopping_list.reduce(
      (s, i) => s + (i.estimated_cost || 0),
      0
    );
    const text = [
      "StockBite Restock Order",
      `Date: ${new Date().toLocaleDateString()}`,
      "",
      ...lines,
      "",
      `Total Est. Cost: ₹${total.toFixed(0)}`,
    ].join("\n");

    navigator.clipboard.writeText(text);
    setCopiedPO(true);
    showToast("Supplier order copied to clipboard!");
    setTimeout(() => setCopiedPO(false), 2000);
  };
  const filteredItems = useMemo(() => {
    if (!data) return [];
    return data.items.filter((i) => {
      const matchTab =
        activeTab === "dashboard" ||
        activeTab === "shopping" ||
        activeTab === "meals" ||
        activeTab === "stats" ||
        activeTab === "notes"
          ? true
          : i.storage_zone === activeTab;
      const matchSearch =
        i.name.toLowerCase().includes(search.toLowerCase()) ||
        i.category.toLowerCase().includes(search.toLowerCase());
      return matchTab && matchSearch;
    });
  }, [data, activeTab, search]);

  if (!data) {
    return (
      <div className="min-h-screen bg-[#FAF7F2] flex items-center justify-center text-[#5C5449]">
        Loading StockBite Kitchen Manager...
      </div>
    );
  }

  const totalItems = data.stats.total_items || 1;
  const freshCount = Math.max(0, totalItems - data.stats.expiring_soon_count - data.stats.expired_count);

  const expiryBadge = (days: number | null) => {
    if (days === null) return <span className="text-xs px-2.5 py-0.5 rounded-full bg-[#EFEBE3] text-[#6B6257]">No expiry</span>;
    if (days < 0) return <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-[#FBEAE8] text-[#B84A39]">Expired</span>;
    if (days <= 3) return <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-[#FDF3E3] text-[#B87B28]">{days === 0 ? "Today" : `${days}d left`}</span>;
    return <span className="text-xs font-medium px-2.5 py-0.5 rounded-full bg-[#EDF4EB] text-[#5B7A52]">Fresh ({days}d)</span>;
  };

  return (
    <div className="min-h-screen bg-[#FAF7F2] text-[#3E372F] flex">
      {/* Warm Sage Sidebar */}
      <aside className="w-60 bg-[#FFFFFF] border-r border-[#EAE3D7] hidden md:flex flex-col p-4 shrink-0">
        <div className="flex items-center gap-2.5 px-2 py-3 mb-4">
          <div className="w-9 h-9 rounded-xl bg-[#6B8E67] flex items-center justify-center text-white">
            <Leaf className="w-5 h-5" />
          </div>
          <div>
            <div className="font-bold text-base leading-tight text-[#3E372F]">StockBite</div>
            <div className="text-[11px] text-[#8C8173]">Pantry &amp; Kitchen Manager</div>
          </div>
        </div>

        <nav className="space-y-1 flex-1">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                onClick={() => setActiveTab(id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition cursor-pointer ${
                  active
                    ? "bg-[#6B8E67] text-white shadow-sm"
                    : "text-[#6B6257] hover:bg-[#F3EFE8]"
                }`}
              >
                <Icon className="w-4 h-4" />
                {label}
                {id === "shopping" && data.stats.shopping_list_count > 0 && (
                  <span className={`ml-auto text-xs px-2 py-0.5 rounded-full font-semibold ${active ? "bg-white/25 text-white" : "bg-[#FDF3E3] text-[#B87B28]"}`}>
                    {data.stats.shopping_list_count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="mt-4 p-3.5 rounded-xl bg-[#F5F1E8] text-xs text-[#6B6257]">
          <div className="font-semibold text-[#3E372F] mb-0.5">Live Kitchen Value</div>
          <div className="text-lg font-bold text-[#6B8E67]">
            ₹{data.stats.total_stock_value.toLocaleString("en-IN")}
          </div>
          <div className="text-[11px] mt-0.5">Waste logged: ₹{data.stats.waste_loss.toLocaleString("en-IN")}</div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="bg-white/80 backdrop-blur border-b border-[#EAE3D7] px-6 py-4 flex flex-wrap items-center justify-between gap-4 sticky top-0 z-10">
          <div>
            <h1 className="text-xl font-bold text-[#3E372F]">
              {activeTab === "dashboard" ? "Good Afternoon! 🌿" : NAV_ITEMS.find((n) => n.id === activeTab)?.label}
            </h1>
            <p className="text-xs text-[#8C8173]">
              Organize, track expiry dates, reduce waste &amp; reorder smarter.
            </p>
          </div>

          <div className="flex items-center gap-3">
            <div className="relative">
              <Search className="w-4 h-4 text-[#8C8173] absolute left-3 top-2.5" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search ingredients..."
                className="pl-9 pr-3 py-2 text-sm bg-[#FAF7F2] border border-[#E2DACB] rounded-xl focus:outline-none focus:border-[#6B8E67] w-52"
              />
            </div>
            <button
              onClick={() => setNewItemOpen(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold bg-[#6B8E67] hover:bg-[#5A7B56] text-white rounded-xl transition cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Add Item
            </button>
          </div>
        </header>

        <main className="p-6 max-w-6xl w-full mx-auto space-y-6">
          {/* 4 KPI Cards (Matches Reference Image) */}
          {activeTab === "dashboard" && (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white border border-[#EAE3D7] rounded-2xl p-4">
                  <div className="text-xs text-[#6B8E67] font-semibold">Total Items</div>
                  <div className="text-3xl font-bold text-[#3E372F] mt-1">{data.stats.total_items}</div>
                </div>
                <div className="bg-white border border-[#EAE3D7] rounded-2xl p-4">
                  <div className="text-xs text-[#B87B28] font-semibold">Expiring Soon</div>
                  <div className="text-3xl font-bold text-[#3E372F] mt-1">{data.stats.expiring_soon_count}</div>
                </div>
                <div className="bg-white border border-[#EAE3D7] rounded-2xl p-4">
                  <div className="text-xs text-[#B84A39] font-semibold">Expired</div>
                  <div className="text-3xl font-bold text-[#3E372F] mt-1">{data.stats.expired_count}</div>
                </div>
                <div
                  onClick={() => setActiveTab("shopping")}
                  className="bg-white border border-[#EAE3D7] hover:border-[#6B8E67] rounded-2xl p-4 cursor-pointer transition"
                >
                  <div className="text-xs text-[#5E7EA1] font-semibold">Shopping List</div>
                  <div className="text-3xl font-bold text-[#3E372F] mt-1">{data.stats.shopping_list_count}</div>
                </div>
              </div>

              {/* Overview Row */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Items by Category */}
                <div className="bg-white border border-[#EAE3D7] rounded-2xl p-5">
                  <h2 className="font-bold text-sm mb-4">Items by Category</h2>
                  <div className="space-y-3">
                    {Object.entries(data.category_counts).map(([cat, count]) => {
                      const pct = Math.round((count / totalItems) * 100);
                      return (
                        <div key={cat} className="space-y-1">
                          <div className="flex justify-between text-xs font-medium">
                            <span>{cat}</span>
                            <span className="text-[#8C8173]">{count} items ({pct}%)</span>
                          </div>
                          <div className="h-2.5 bg-[#F3EFE8] rounded-full overflow-hidden">
                            <div
                              className="h-full rounded-full"
                              style={{ width: `${pct}%`, backgroundColor: CAT_COLORS[cat] || "#8FA89B" }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Expiry Overview */}
                <div className="bg-white border border-[#EAE3D7] rounded-2xl p-5">
                  <h2 className="font-bold text-sm mb-4">Expiry Overview</h2>
                  <div className="space-y-4">
                    <div>
                      <div className="flex justify-between text-xs mb-1">
                        <span className="font-medium text-[#5B7A52]">Fresh</span>
                        <span>{Math.round((freshCount / totalItems) * 100)}%</span>
                      </div>
                      <div className="h-3 bg-[#F3EFE8] rounded-full overflow-hidden">
                        <div className="h-full bg-[#6B8E67] rounded-full" style={{ width: `${(freshCount / totalItems) * 100}%` }} />
                      </div>
                    </div>
                    <div>
                      <div className="flex justify-between text-xs mb-1">
                        <span className="font-medium text-[#B87B28]">Expiring Soon (≤ 3 days)</span>
                        <span>{Math.round((data.stats.expiring_soon_count / totalItems) * 100)}%</span>
                      </div>
                      <div className="h-3 bg-[#F3EFE8] rounded-full overflow-hidden">
                        <div className="h-full bg-[#E0A955] rounded-full" style={{ width: `${(data.stats.expiring_soon_count / totalItems) * 100}%` }} />
                      </div>
                    </div>
                    <div>
                      <div className="flex justify-between text-xs mb-1">
                        <span className="font-medium text-[#B84A39]">Expired</span>
                        <span>{Math.round((data.stats.expired_count / totalItems) * 100)}%</span>
                      </div>
                      <div className="h-3 bg-[#F3EFE8] rounded-full overflow-hidden">
                        <div className="h-full bg-[#C96B59] rounded-full" style={{ width: `${(data.stats.expired_count / totalItems) * 100}%` }} />
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Alerts & Meal Plan Row */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="bg-white border border-[#EAE3D7] rounded-2xl p-5">
                  <div className="flex items-center justify-between mb-3">
                    <h2 className="font-bold text-sm flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 text-[#B87B28]" />
                      Upcoming Expired &amp; Expiring Items
                    </h2>
                  </div>
                  <div className="space-y-2.5">
                    {[...data.expired, ...data.expiring_soon].slice(0, 5).map((item) => (
                      <div key={item.id} className="flex items-center justify-between p-3 rounded-xl bg-[#FAF7F2]">
                        <div>
                          <div className="font-semibold text-sm">{item.name}</div>
                          <div className="text-xs text-[#8C8173]">
                            {item.storage_zone} · {item.quantity} {item.unit} left
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          {expiryBadge(item.days_left)}
                          <button
                            onClick={() => handleAdjust(item.sku, -1, "WASTE", "Expired / spoiled")}
                            className="p-1.5 rounded-lg hover:bg-[#FBEAE8] text-[#B84A39] cursor-pointer"
                            title="Log 1 unit as waste"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="bg-white border border-[#EAE3D7] rounded-2xl p-5">
                  <div className="flex items-center justify-between mb-3">
                    <h2 className="font-bold text-sm">Today&apos;s Meal / Prep Plan</h2>
                    <button onClick={() => setActiveTab("meals")} className="text-xs font-semibold text-[#6B8E67] cursor-pointer">
                      View All
                    </button>
                  </div>
                  <div className="space-y-2.5">
                    {data.meals.slice(0, 3).map((meal) => (
                      <div key={meal.id} className="p-3 rounded-xl bg-[#FAF7F2]">
                        <div className="flex justify-between items-center">
                          <span className="text-[11px] font-bold uppercase text-[#6B8E67]">{meal.meal_slot}</span>
                          <span className="text-[11px] text-[#8C8173]">{meal.servings} servings</span>
                        </div>
                        <div className="font-semibold text-sm mt-0.5">{meal.title}</div>
                        <div className="text-xs text-[#8C8173] mt-0.5">{meal.ingredients_summary}</div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </>
          )}

          {/* Inventory List (Pantry / Fridge / Freezer / Also shown on Dashboard bottom) */}
          {(activeTab === "Pantry" || activeTab === "Fridge" || activeTab === "Freezer" || activeTab === "dashboard") && (
            <div className="bg-white border border-[#EAE3D7] rounded-2xl overflow-hidden">
              <div className="px-5 py-4 border-b border-[#EAE3D7] flex justify-between items-center">
                <h2 className="font-bold text-sm">
                  {activeTab === "dashboard" ? "All Kitchen Inventory" : `${activeTab} Inventory`}
                </h2>
                <span className="text-xs text-[#8C8173]">{filteredItems.length} items</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="bg-[#FAF7F2] border-b border-[#EAE3D7] text-xs text-[#8C8173]">
                      <th className="py-3 px-5">Item</th>
                      <th className="py-3 px-5">Zone</th>
                      <th className="py-3 px-5">Stock</th>
                      <th className="py-3 px-5">Expiry</th>
                      <th className="py-3 px-5 text-right">Quick Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F0EAE0]">
                    {filteredItems.map((item) => (
                      <tr key={item.id} className="hover:bg-[#FAF7F2]/60 transition">
                        <td className="py-3.5 px-5">
                          <div className="font-semibold">{item.name}</div>
                          <div className="text-xs text-[#8C8173]">{item.category} · ₹{item.unit_cost}/{item.unit}</div>
                        </td>
                        <td className="py-3.5 px-5 text-xs text-[#6B6257]">{item.storage_zone}</td>
                        <td className="py-3.5 px-5 font-semibold">
                          {item.quantity} <span className="text-xs font-normal text-[#8C8173]">{item.unit}</span>
                        </td>
                        <td className="py-3.5 px-5">{expiryBadge(item.days_left)}</td>
                        <td className="py-3.5 px-5">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              onClick={() => handleAdjust(item.sku, -1, "USE", "Kitchen prep")}
                              className="p-1.5 rounded-lg bg-[#F3EFE8] hover:bg-[#E7E0D3] text-[#3E372F] cursor-pointer"
                              title="Use 1 unit"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => handleAdjust(item.sku, 5, "RESTOCK", "Delivery received")}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#EDF4EB] hover:bg-[#DCE9D8] text-[#4C6E44] text-xs font-semibold cursor-pointer"
                              title="Receive delivery (+5)"
                            >
                              <PackagePlus className="w-3.5 h-3.5" /> +5
                            </button>
                            <button
                              onClick={() => handleAdjust(item.sku, -1, "WASTE", "Spoiled / dropped")}
                              className="p-1.5 rounded-lg bg-[#FBEAE8] hover:bg-[#F5D6D2] text-[#B84A39] cursor-pointer"
                              title="Log waste (-1)"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Auto-Generated Supplier Shopping List */}
          {activeTab === "shopping" && (
            <div className="bg-white border border-[#EAE3D7] rounded-2xl p-6 space-y-4">
              <div className="flex flex-wrap justify-between items-center gap-3">
                <div>
                  <h2 className="font-bold text-base">Auto-Generated Shopping &amp; Reorder List</h2>
                  <p className="text-xs text-[#8C8173]">Items at or below their minimum safety level.</p>
                </div>
                <button
                  onClick={handleCopyPO}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#6B8E67] text-white text-sm font-semibold cursor-pointer"
                >
                  {copiedPO ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  {copiedPO ? "Copied!" : "Copy Supplier Order"}
                </button>
              </div>
              {data.shopping_list.length === 0 ? (
                <div className="p-8 text-center text-sm text-[#8C8173] bg-[#FAF7F2] rounded-xl">
                  Everything is well stocked! Nothing needs reordering right now.
                </div>
              ) : (
                <div className="divide-y divide-[#F0EAE0]">
                  {data.shopping_list.map((i) => (
                    <div key={i.id} className="py-3.5 flex justify-between items-center">
                      <div>
                        <div className="font-semibold text-sm">{i.name}</div>
                        <div className="text-xs text-[#8C8173]">Supplier: {i.supplier_name} · Currently {i.quantity} {i.unit}</div>
                      </div>
                      <div className="text-right">
                        <div className="font-bold text-sm text-[#6B8E67]">Order {i.order_qty} {i.unit}</div>
                        <div className="text-xs text-[#8C8173]">Est. ₹{i.estimated_cost}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Meal Planner */}
          {activeTab === "meals" && (
            <div className="space-y-5">
              {data.expiring_soon.length > 0 && (
                <div className="bg-[#FFF7E8] border border-[#E9D3A9] rounded-2xl p-4">
                  <div className="flex items-center gap-2 text-sm font-bold text-[#A87328]">
                    <AlertTriangle className="w-4 h-4" />
                    Use expiring soon
                  </div>
                  <p className="text-xs text-[#806845] mt-1">
                    Plan meals with {data.expiring_soon.map((item) => item.name).join(", ")} before they expire.
                  </p>
                </div>
              )}

              <div className="flex justify-end">
                <button
                  onClick={() => { resetMealForm(); setMealFormOpen(true); }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold bg-[#6B8E67] hover:bg-[#5A7B56] text-white rounded-xl cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Plan Meal
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-7 gap-2">
                {getWeekDates().map((date) => {
                  const dayMeals = data.meals.filter((meal) => (meal.planned_date || "").slice(0, 10) === date);
                  const label = new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
                  return (
                    <div key={date} className="bg-white border border-[#EAE3D7] rounded-2xl p-3 min-h-44">
                      <h3 className="text-xs font-bold text-[#6B6257] mb-3">{label}</h3>
                      <div className="space-y-2">
                        {dayMeals.length === 0 ? (
                          <button onClick={() => { resetMealForm(); setMealForm((current) => ({ ...current, planned_date: date })); setMealFormOpen(true); }} className="w-full text-xs text-[#A69C8D] border border-dashed border-[#DDD3C2] rounded-xl py-3 hover:bg-[#FAF7F2] cursor-pointer">
                            + Add meal
                          </button>
                        ) : dayMeals.map((meal) => {
                          const requirement = meal.ingredient_requirements?.[0];
                          const inventoryItem = requirement ? data.items.find((item) => item.sku === requirement.sku) : undefined;
                          const ready = !requirement || (inventoryItem && inventoryItem.quantity >= requirement.quantity);
                          return (
                            <div key={meal.id} className="rounded-xl bg-[#FAF7F2] p-2.5">
                              <div className="flex items-start justify-between gap-1">
                                <div>
                                  <div className="text-[10px] font-bold uppercase text-[#6B8E67]">{meal.meal_slot}</div>
                                  <div className="text-xs font-bold mt-0.5">{meal.title}</div>
                                </div>
                                <button onClick={() => handleDeleteMeal(meal.id)} className="text-[#B84A39] p-0.5 cursor-pointer" title="Delete meal">
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                              <p className="text-[10px] text-[#8C8173] mt-1 line-clamp-2">{meal.ingredients_summary}</p>
                              <div className={`mt-2 text-[10px] font-semibold ${ready ? "text-[#6B8E67]" : "text-[#B84A39]"}`}>
                                {requirement
                                  ? ready ? "Ready to cook" : `Missing: ${requirement.quantity} ${requirement.unit} ${requirement.name}`
                                  : "No ingredient linked"}
                              </div>
                              {requirement && !ready && (
                                <button onClick={() => handleAddMissingToShopping(requirement)} className="mt-2 w-full text-[10px] px-1 py-1.5 rounded-lg bg-[#FFF7E8] border border-[#E9D3A9] text-[#806845] cursor-pointer">
                                  Add missing to Shopping List
                                </button>
                              )}
                              <div className="flex gap-1 mt-2">
                                <button onClick={() => handleEditMeal(meal)} className="flex-1 text-[10px] px-1 py-1.5 rounded-lg bg-white border border-[#EAE3D7] cursor-pointer">Edit</button>
                                <button onClick={() => handleCookMeal(meal)} disabled={!ready} className="flex-1 text-[10px] px-1 py-1.5 rounded-lg bg-[#6B8E67] text-white cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed">Cook</button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Statistics & Audit Log */}
          {activeTab === "stats" && (
            <div className="bg-white border border-[#EAE3D7] rounded-2xl p-6 space-y-4">
              <h2 className="font-bold text-base">Recent Stock &amp; Waste History</h2>
              <div className="divide-y divide-[#F0EAE0] text-sm">
                {data.logs.map((l) => (
                  <div key={l.id} className="py-3 flex justify-between items-center">
                    <div>
                      <span className="font-semibold">{l.item_name}</span>
                      <span className="text-xs text-[#8C8173] ml-2">({l.action_type}) {l.reason}</span>
                    </div>
                    <div className="text-right text-xs">
                      <div className="font-bold">{l.delta_qty > 0 ? `+${l.delta_qty}` : l.delta_qty}</div>
                      <div className="text-[#8C8173]">₹{l.cost_impact}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Notes & Reminders */}
          {activeTab === "notes" && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <form onSubmit={handleAddNote} className="bg-white border border-[#EAE3D7] rounded-2xl p-5 space-y-3 h-fit">
                <h2 className="font-bold text-sm">Add Kitchen Note</h2>
                <input
                  value={noteForm.title}
                  onChange={(e) => setNoteForm({ ...noteForm, title: e.target.value })}
                  placeholder="Title"
                  className="w-full px-3 py-2 text-sm bg-[#FAF7F2] border border-[#E2DACB] rounded-xl"
                />
                <textarea
                  value={noteForm.body}
                  onChange={(e) => setNoteForm({ ...noteForm, body: e.target.value })}
                  placeholder="Storage tip or reminder..."
                  rows={3}
                  className="w-full px-3 py-2 text-sm bg-[#FAF7F2] border border-[#E2DACB] rounded-xl"
                />
                <button className="w-full py-2 rounded-xl bg-[#6B8E67] text-white text-sm font-semibold cursor-pointer">
                  Save Note
                </button>
              </form>
              <div className="lg:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-4">
                {data.notes.map((n) => (
                  <div key={n.id} className="bg-white border border-[#EAE3D7] rounded-2xl p-4">
                    <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-[#F5F1E8] text-[#6B6257]">{n.tag}</span>
                    <h3 className="font-bold text-sm mt-2">{n.title}</h3>
                    <p className="text-xs text-[#6B6257] mt-1">{n.body}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Meal Planner Modal */}
      {mealFormOpen && (
        <div className="fixed inset-0 bg-black/30 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <form onSubmit={handleSaveMeal} className="bg-white rounded-2xl p-6 max-w-md w-full space-y-3 shadow-xl border border-[#EAE3D7]">
            <h2 className="font-bold text-lg">{editingMealId ? "Edit Meal" : "Plan a Meal"}</h2>
            <input required placeholder="Meal title" value={mealForm.title} onChange={(e) => setMealForm({ ...mealForm, title: e.target.value })} className="w-full px-3 py-2 text-sm border border-[#E2DACB] rounded-xl" />
            <div className="grid grid-cols-2 gap-3">
              <select value={mealForm.meal_slot} onChange={(e) => setMealForm({ ...mealForm, meal_slot: e.target.value })} className="px-3 py-2 text-sm border border-[#E2DACB] rounded-xl">
                <option>Breakfast</option><option>Lunch</option><option>Dinner</option><option>Prep</option>
              </select>
              <input type="date" value={mealForm.planned_date} onChange={(e) => setMealForm({ ...mealForm, planned_date: e.target.value })} className="px-3 py-2 text-sm border border-[#E2DACB] rounded-xl" />
            </div>
            <textarea placeholder="Ingredients summary" value={mealForm.ingredients_summary} onChange={(e) => setMealForm({ ...mealForm, ingredients_summary: e.target.value })} className="w-full px-3 py-2 text-sm border border-[#E2DACB] rounded-xl min-h-20" />
            <div className="grid grid-cols-2 gap-3">
              <input type="number" min="1" value={mealForm.servings} onChange={(e) => setMealForm({ ...mealForm, servings: Number(e.target.value) })} className="px-3 py-2 text-sm border border-[#E2DACB] rounded-xl" placeholder="Servings" />
              <input type="number" min="0.1" step="0.1" value={mealForm.ingredient_quantity} onChange={(e) => setMealForm({ ...mealForm, ingredient_quantity: Number(e.target.value) })} className="px-3 py-2 text-sm border border-[#E2DACB] rounded-xl" placeholder="Required qty" />
            </div>
            <select value={mealForm.ingredient_sku} onChange={(e) => setMealForm({ ...mealForm, ingredient_sku: e.target.value })} className="w-full px-3 py-2 text-sm border border-[#E2DACB] rounded-xl">
              <option value="">Link inventory ingredient (optional)</option>
              {data.items.map((item) => (
                <option key={item.sku} value={item.sku}>{item.name} ({item.quantity} {item.unit})</option>
              ))}
            </select>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => { setMealFormOpen(false); resetMealForm(); }} className="px-4 py-2 text-sm rounded-xl bg-[#F3EFE8] cursor-pointer">Cancel</button>
              <button type="submit" className="px-4 py-2 text-sm font-semibold rounded-xl bg-[#6B8E67] text-white cursor-pointer">{editingMealId ? "Save Changes" : "Add Meal"}</button>
            </div>
          </form>
        </div>
      )}

      {/* Add Item Modal */}
      {newItemOpen && (
        <div className="fixed inset-0 bg-black/30 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <form onSubmit={handleAddItem} className="bg-white rounded-2xl p-6 max-w-md w-full space-y-3 shadow-xl border border-[#EAE3D7]">
            <h2 className="font-bold text-lg">Add Inventory Item</h2>
            <input required placeholder="Item name (e.g. Greek Yogurt)" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="w-full px-3 py-2 text-sm border border-[#E2DACB] rounded-xl" />
            <div className="grid grid-cols-2 gap-3">
              <select value={form.storage_zone} onChange={(e) => setForm({ ...form, storage_zone: e.target.value })} className="px-3 py-2 text-sm border border-[#E2DACB] rounded-xl">
                <option>Pantry</option><option>Fridge</option><option>Freezer</option>
              </select>
              <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className="px-3 py-2 text-sm border border-[#E2DACB] rounded-xl">
                <option>Produce</option><option>Dairy</option><option>Meat &amp; Poultry</option><option>Bakery</option><option>Pantry</option><option>Beverages</option>
              </select>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <input type="number" placeholder="Qty" value={form.quantity} onChange={(e) => setForm({ ...form, quantity: Number(e.target.value) })} className="px-3 py-2 text-sm border border-[#E2DACB] rounded-xl" />
              <input placeholder="Unit" value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} className="px-3 py-2 text-sm border border-[#E2DACB] rounded-xl" />
              <input type="number" placeholder="Cost ₹" value={form.unit_cost} onChange={(e) => setForm({ ...form, unit_cost: Number(e.target.value) })} className="px-3 py-2 text-sm border border-[#E2DACB] rounded-xl" />
            </div>
            <input type="date" value={form.expiry_date} onChange={(e) => setForm({ ...form, expiry_date: e.target.value })} className="w-full px-3 py-2 text-sm border border-[#E2DACB] rounded-xl" />
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setNewItemOpen(false)} className="px-4 py-2 text-sm rounded-xl bg-[#F3EFE8] cursor-pointer">Cancel</button>
              <button type="submit" disabled={isSavingItem} className="px-4 py-2 text-sm font-semibold rounded-xl bg-[#6B8E67] text-white cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed">{isSavingItem ? "Saving..." : "Save Item"}</button>
            </div>
          </form>
        </div>
      )}

      {toast && (
        <div className="fixed bottom-5 right-5 bg-[#3E372F] text-white px-4 py-2.5 rounded-xl text-xs font-medium shadow-lg z-50">
          {toast}
        </div>
      )}
    </div>
  );
}
