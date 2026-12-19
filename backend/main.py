import os
import json
from pathlib import Path
from datetime import date, datetime
from typing import Optional
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from supabase import create_client, Client
from dotenv import load_dotenv

load_dotenv()

SUPABASE_URL = os.getenv("SUPABASE_URL")
SUPABASE_SERVICE_KEY = os.getenv("SUPABASE_SERVICE_ROLE_KEY")
FRONTEND_URL = os.getenv("FRONTEND_URL", "http://localhost:3000,http://127.0.0.1:3000")

if not SUPABASE_URL or not SUPABASE_SERVICE_KEY:
    raise RuntimeError("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in backend/.env")

supabase: Optional[Client] = None
try:
    supabase = create_client(SUPABASE_URL, SUPABASE_SERVICE_KEY)
except Exception as exc:
    print(f"Supabase connection unavailable: {exc}")

LOCAL_DATA_FILE = Path(__file__).with_name("local_data.json")
LOCAL_MEALS_FILE = Path(__file__).with_name("local_meals.json")
LOCAL_SHOPPING_FILE = Path(__file__).with_name("local_shopping.json")


def load_local_items():
    if not LOCAL_DATA_FILE.exists():
        return []
    try:
        return json.loads(LOCAL_DATA_FILE.read_text(encoding="utf-8"))
    except (json.JSONDecodeError, OSError):
        return []


def save_local_items(items):
    LOCAL_DATA_FILE.write_text(json.dumps(items, ensure_ascii=False, indent=2), encoding="utf-8")


local_items = load_local_items()
local_logs = []
try:
    local_meals = json.loads(LOCAL_MEALS_FILE.read_text(encoding="utf-8"))
except (json.JSONDecodeError, OSError):
    local_meals = []
try:
    local_shopping = json.loads(LOCAL_SHOPPING_FILE.read_text(encoding="utf-8"))
except (json.JSONDecodeError, OSError):
    local_shopping = []

app = FastAPI(title="StockBite V2 — Kitchen & Pantry Manager API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in FRONTEND_URL.split(",")],
    allow_methods=["*"],
    allow_headers=["*"],
)


class NewItem(BaseModel):
    sku: str
    name: str
    category: str
    storage_zone: str
    quantity: float = Field(..., ge=0)
    par_level: float = Field(..., gt=0)
    safety_threshold: float = Field(..., ge=0)
    unit: str
    unit_cost: float = Field(default=0, ge=0)
    expiry_date: Optional[str] = None
    supplier_name: Optional[str] = "Local Wholesale"
    notes: Optional[str] = ""


class AdjustStock(BaseModel):
    sku: str
    delta: float
    action_type: str  # RESTOCK, USE, WASTE, EXPIRED
    reason: Optional[str] = ""


class NewNote(BaseModel):
    title: str
    body: str
    tag: Optional[str] = "Storage Tip"


class NewMeal(BaseModel):
    meal_slot: str
    title: str
    ingredients_summary: str
    servings: int = 1
    planned_date: Optional[str] = None
    ingredient_requirements: list = Field(default_factory=list)


@app.get("/")
async def root():
    return {"service": "StockBite V2 API", "status": "ONLINE", "docs": "/docs"}


@app.get("/api/dashboard")
async def get_dashboard():
    if supabase is None:
        items = local_items
        logs = local_logs
        meals = local_meals
        notes = []
    else:
        items = supabase.table("inventory_items").select("*").order("expiry_date").execute().data or []
        logs = supabase.table("inventory_logs").select("*").order("created_at", desc=True).limit(20).execute().data or []
        meals = supabase.table("meal_plans").select("*").order("created_at", desc=False).execute().data or []
        notes = supabase.table("kitchen_notes").select("*").order("created_at", desc=True).execute().data or []

    today = date.today()
    expiring_soon = []
    expired = []
    shopping_list = []
    category_counts = {}
    total_stock_value = 0.0

    for item in items:
        qty = float(item.get("quantity", 0))
        cost = float(item.get("unit_cost", 0))
        total_stock_value += qty * cost

        cat = item.get("category", "Other")
        category_counts[cat] = category_counts.get(cat, 0) + 1

        # Expiry classification
        exp_str = item.get("expiry_date")
        if exp_str:
            exp_dt = datetime.strptime(exp_str[:10], "%Y-%m-%d").date()
            days_left = (exp_dt - today).days
            item["days_left"] = days_left
            if days_left < 0:
                expired.append(item)
            elif days_left <= 3:
                expiring_soon.append(item)
        else:
            item["days_left"] = None

        # Shopping / Reorder list
        safety = float(item.get("safety_threshold", 0))
        par = float(item.get("par_level", 0))
        if qty <= safety:
            needed = max(0, round(par - qty, 2))
            shopping_list.append({
                **item,
                "order_qty": needed,
                "estimated_cost": round(needed * cost, 2),
            })

    if supabase is None:
        for sku in local_shopping:
            item = next((row for row in items if row.get("sku") == sku), None)
            if item and not any(row.get("sku") == sku for row in shopping_list):
                qty = float(item.get("quantity", 0))
                par = float(item.get("par_level", 0))
                cost = float(item.get("unit_cost", 0))
                needed = max(0, round(par - qty, 2))
                shopping_list.append({
                    **item,
                    "order_qty": needed,
                    "estimated_cost": round(needed * cost, 2),
                })

    waste_total = sum(
        float(l.get("cost_impact", 0))
        for l in logs
        if l.get("action_type") in ("WASTE", "EXPIRED")
    )

    return {
        "items": items,
        "logs": logs,
        "meals": meals,
        "notes": notes,
        "stats": {
            "total_items": len(items),
            "expiring_soon_count": len(expiring_soon),
            "expired_count": len(expired),
            "shopping_list_count": len(shopping_list),
            "total_stock_value": round(total_stock_value, 2),
            "waste_loss": round(waste_total, 2),
        },
        "expiring_soon": expiring_soon,
        "expired": expired,
        "shopping_list": shopping_list,
        "category_counts": category_counts,
    }


@app.post("/api/items")
async def add_item(item: NewItem):
    if supabase is None:
        existing = next((row for row in local_items if row["sku"] == item.sku), None)
        if existing:
            raise HTTPException(status_code=400, detail="SKU already exists")
        record = item.model_dump()
        record["id"] = f"local-{len(local_items) + 1}"
        record["days_left"] = None
        if record["expiry_date"]:
            expiry = datetime.strptime(record["expiry_date"][:10], "%Y-%m-%d").date()
            record["days_left"] = (expiry - date.today()).days
        local_items.append(record)
        save_local_items(local_items)
        local_logs.insert(0, {
            "id": f"local-log-{len(local_logs) + 1}",
            "item_sku": item.sku,
            "item_name": item.name,
            "action_type": "ADD",
            "delta_qty": item.quantity,
            "cost_impact": item.quantity * item.unit_cost,
            "reason": f"Added to {item.storage_zone}",
            "created_at": datetime.now().isoformat(),
        })
        return record
    try:
        res = supabase.table("inventory_items").insert(item.model_dump()).execute()
        supabase.table("inventory_logs").insert({
            "item_sku": item.sku,
            "item_name": item.name,
            "action_type": "ADD",
            "delta_qty": item.quantity,
            "cost_impact": item.quantity * item.unit_cost,
            "reason": f"Added to {item.storage_zone}",
        }).execute()
        return res.data[0]
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))


@app.post("/api/items/adjust")
async def adjust_item(payload: AdjustStock):
    if supabase is None:
        item = next((row for row in local_items if row["sku"] == payload.sku), None)
        if item is None:
            raise HTTPException(status_code=400, detail="ITEM_NOT_FOUND")
        new_quantity = float(item["quantity"]) + payload.delta
        if new_quantity < 0:
            raise HTTPException(status_code=400, detail="INSUFFICIENT_STOCK")
        item["quantity"] = new_quantity
        save_local_items(local_items)
        cost = abs(payload.delta) * float(item.get("unit_cost", 0))
        local_logs.insert(0, {
            "id": f"local-log-{len(local_logs) + 1}",
            "item_sku": payload.sku,
            "item_name": item["name"],
            "action_type": payload.action_type,
            "delta_qty": payload.delta,
            "cost_impact": cost,
            "reason": payload.reason or "",
            "created_at": datetime.now().isoformat(),
        })
        return {"success": True, "sku": payload.sku, "new_quantity": new_quantity}
    res = supabase.rpc(
        "adjust_inventory_atomic",
        {
            "p_sku": payload.sku,
            "p_delta": payload.delta,
            "p_action_type": payload.action_type,
            "p_reason": payload.reason or "",
        },
    ).execute()

    data = res.data or {}
    if not data.get("success"):
        raise HTTPException(status_code=400, detail=data.get("error", "ADJUST_FAILED"))
    return data


@app.post("/api/notes")
async def add_note(note: NewNote):
    if supabase is None:
        raise HTTPException(status_code=503, detail="Supabase is not configured")
    res = supabase.table("kitchen_notes").insert(note.model_dump()).execute()
    return res.data[0]


@app.post("/api/shopping/add/{sku}")
async def add_missing_to_shopping(sku: str):
    if supabase is not None:
        return {"success": True}
    if sku not in local_shopping:
        local_shopping.append(sku)
        LOCAL_SHOPPING_FILE.write_text(json.dumps(local_shopping, indent=2), encoding="utf-8")
    return {"success": True}


@app.post("/api/meals")
async def add_meal(meal: NewMeal):
    if supabase is None:
        record = meal.model_dump()
        record["id"] = f"meal-{len(local_meals) + 1}"
        record["planned_date"] = record["planned_date"] or date.today().isoformat()
        record.setdefault("ingredient_requirements", [])
        local_meals.append(record)
        LOCAL_MEALS_FILE.write_text(json.dumps(local_meals, ensure_ascii=False, indent=2), encoding="utf-8")
        return record
    payload = meal.model_dump()
    payload["planned_date"] = payload["planned_date"] or date.today().isoformat()
    payload.pop("ingredient_requirements", None)
    res = supabase.table("meal_plans").insert(payload).execute()
    record = res.data[0]
    record["ingredient_requirements"] = meal.ingredient_requirements
    return record


@app.put("/api/meals/{meal_id}")
async def update_meal(meal_id: str, meal: NewMeal):
    if supabase is None:
        index = next((i for i, row in enumerate(local_meals) if row["id"] == meal_id), None)
        if index is None:
            raise HTTPException(status_code=404, detail="Meal not found")
        record = meal.model_dump()
        record["id"] = meal_id
        record["planned_date"] = record["planned_date"] or date.today().isoformat()
        local_meals[index] = record
        LOCAL_MEALS_FILE.write_text(json.dumps(local_meals, ensure_ascii=False, indent=2), encoding="utf-8")
        return record
    payload = meal.model_dump()
    payload["planned_date"] = payload["planned_date"] or date.today().isoformat()
    payload.pop("ingredient_requirements", None)
    res = supabase.table("meal_plans").update(payload).eq("id", meal_id).execute()
    if not res.data:
        raise HTTPException(status_code=404, detail="Meal not found")
    record = res.data[0]
    record["ingredient_requirements"] = meal.ingredient_requirements
    return record


@app.delete("/api/meals/{meal_id}")
async def delete_meal(meal_id: str):
    if supabase is None:
        before = len(local_meals)
        local_meals[:] = [row for row in local_meals if row["id"] != meal_id]
        if len(local_meals) == before:
            raise HTTPException(status_code=404, detail="Meal not found")
        LOCAL_MEALS_FILE.write_text(json.dumps(local_meals, ensure_ascii=False, indent=2), encoding="utf-8")
        return {"success": True}
    res = supabase.table("meal_plans").delete().eq("id", meal_id).execute()
    if not res.data:
        raise HTTPException(status_code=404, detail="Meal not found")
    return {"success": True}


@app.post("/api/meals/{meal_id}/cook")
async def cook_meal(meal_id: str):
    meal = next((row for row in local_meals if row["id"] == meal_id), None) if supabase is None else None
    if supabase is not None:
        res = supabase.table("meal_plans").select("*").eq("id", meal_id).execute()
        meal = res.data[0] if res.data else None
    if meal is None:
        raise HTTPException(status_code=404, detail="Meal not found")

    requirements = meal.get("ingredient_requirements", [])
    if not requirements:
        raise HTTPException(status_code=400, detail="Add an inventory ingredient to this meal first")

    for requirement in requirements:
        sku = requirement["sku"]
        quantity = float(requirement["quantity"])
        if supabase is None:
            item = next((row for row in local_items if row["sku"] == sku), None)
            if item is None or float(item["quantity"]) < quantity:
                raise HTTPException(status_code=400, detail=f"Not enough {requirement['name']}")

    for requirement in requirements:
        sku = requirement["sku"]
        quantity = float(requirement["quantity"])
        if supabase is None:
            item = next(row for row in local_items if row["sku"] == sku)
            item["quantity"] = float(item["quantity"]) - quantity
            local_logs.insert(0, {
                "id": f"local-log-{len(local_logs) + 1}",
                "item_sku": sku,
                "item_name": requirement["name"],
                "action_type": "USE",
                "delta_qty": -quantity,
                "cost_impact": quantity * float(item.get("unit_cost", 0)),
                "reason": f"Cooked/prepped: {meal['title']}",
                "created_at": datetime.now().isoformat(),
            })
        else:
            result = supabase.rpc("adjust_inventory_atomic", {
                "p_sku": sku,
                "p_delta": -quantity,
                "p_action_type": "USE",
                "p_reason": f"Cooked/prepped: {meal['title']}",
            }).execute()
            if not (result.data or {}).get("success"):
                raise HTTPException(status_code=400, detail=result.data.get("error", "INSUFFICIENT_STOCK"))

    if supabase is None:
        save_local_items(local_items)
    return {"success": True}
