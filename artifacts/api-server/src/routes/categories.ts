import { Router } from "express";
import { db } from "@workspace/db";
import { categoriesTable, productsTable, purchasesTable, purchaseItemsTable, payablesTable } from "@workspace/db";
import { eq, sql, inArray } from "drizzle-orm";
import { CreateCategoryBody, UpdateCategoryBody } from "@workspace/api-zod";
import { broadcastRefresh } from "../lib/websocket";
import * as XLSX from "xlsx";

const router = Router();

interface SyncSummary {
  productsUpdated: number;
  purchaseItemsUpdated: number;
  purchasesUpdated: number;
  payablesSynced: number;
}

/**
 * Auto-Sync Harga Kategori ke:
 * 1. Master Barang (products) yang harganya masih Rp 0 (atau sebelumnya mengikuti harga kategori lama)
 * 2. Faktur Pembelian (purchase_items, purchases, payables) yang masih Rp 0 (Belum Ada Harga)
 *    Catatan: Tidak pernah mengubah faktur pembelian lama yang sudah memiliki harga > 0.
 */
async function syncCategoryPrices(
  categoryId: number,
  prevPrices?: {
    costPricePerMeter?: number;
    pricePerMeter?: number;
    costPricePerRoll?: number | null;
    pricePerRoll?: number | null;
  }
): Promise<SyncSummary> {
  const summary: SyncSummary = {
    productsUpdated: 0,
    purchaseItemsUpdated: 0,
    purchasesUpdated: 0,
    payablesSynced: 0,
  };

  const [cat] = await db.select().from(categoriesTable).where(eq(categoriesTable.id, categoryId)).limit(1);
  if (!cat) return summary;

  const catCost = parseFloat(String(cat.costPricePerMeter ?? "0")) || 0;
  const catSell = parseFloat(String(cat.pricePerMeter ?? "0")) || 0;
  const catCostRoll = cat.costPricePerRoll !== null && cat.costPricePerRoll !== undefined ? parseFloat(String(cat.costPricePerRoll)) : null;
  const catSellRoll = cat.pricePerRoll !== null && cat.pricePerRoll !== undefined ? parseFloat(String(cat.pricePerRoll)) : null;

  if (catCost <= 0 && catSell <= 0 && !catCostRoll && !catSellRoll) {
    return summary;
  }

  // 1. Sync ke Master Barang dalam kategori ini
  const catProducts = await db.select().from(productsTable).where(eq(productsTable.categoryId, categoryId));
  const productIds: number[] = [];

  for (const prod of catProducts) {
    productIds.push(prod.id);
    const prodCost = parseFloat(String(prod.costPricePerMeter ?? "0")) || 0;
    const prodSell = parseFloat(String(prod.pricePerMeter ?? "0")) || 0;
    const prodCostRoll = prod.costPricePerRoll !== null && prod.costPricePerRoll !== undefined ? parseFloat(String(prod.costPricePerRoll)) : null;
    const prodSellRoll = prod.pricePerRoll !== null && prod.pricePerRoll !== undefined ? parseFloat(String(prod.pricePerRoll)) : null;

    const prodUpdates: any = {};
    if (catCost > 0 && (prodCost <= 0 || (prevPrices?.costPricePerMeter && prevPrices.costPricePerMeter > 0 && prodCost === prevPrices.costPricePerMeter && catCost !== prodCost))) {
      prodUpdates.costPricePerMeter = String(catCost);
    }
    if (catSell > 0 && (prodSell <= 0 || (prevPrices?.pricePerMeter && prevPrices.pricePerMeter > 0 && prodSell === prevPrices.pricePerMeter && catSell !== prodSell))) {
      prodUpdates.pricePerMeter = String(catSell);
    }
    if (catCostRoll && catCostRoll > 0 && (!prodCostRoll || prodCostRoll <= 0)) {
      prodUpdates.costPricePerRoll = String(catCostRoll);
    }
    if (catSellRoll && catSellRoll > 0 && (!prodSellRoll || prodSellRoll <= 0)) {
      prodUpdates.pricePerRoll = String(catSellRoll);
    }

    if (Object.keys(prodUpdates).length > 0) {
      prodUpdates.updatedAt = new Date();
      await db.update(productsTable).set(prodUpdates).where(eq(productsTable.id, prod.id));
      summary.productsUpdated++;
    }
  }

  // 2. Sync ke Faktur Pembelian yang masih Rp 0 (hanya jika Harga Beli / Modal > 0)
  if (catCost > 0 && productIds.length > 0) {
    const relatedItems = await db
      .select()
      .from(purchaseItemsTable)
      .where(inArray(purchaseItemsTable.productId, productIds));

    const affectedPurchaseIds = new Set<number>();

    for (const item of relatedItems) {
      const itemPrice = parseFloat(String(item.pricePerMeter ?? "0")) || 0;
      if (itemPrice <= 0) {
        const meters = parseFloat(String(item.meters ?? "0")) || 0;
        const newSubtotal = Math.round(meters * catCost);
        await db
          .update(purchaseItemsTable)
          .set({
            pricePerMeter: String(catCost),
            subtotal: String(newSubtotal),
          })
          .where(eq(purchaseItemsTable.id, item.id));

        summary.purchaseItemsUpdated++;
        affectedPurchaseIds.add(item.purchaseId);
      }
    }

    // Hitung ulang total faktur pembelian & sinkronkan kewajiban hutang (payables)
    for (const purchaseId of affectedPurchaseIds) {
      const [purchase] = await db.select().from(purchasesTable).where(eq(purchasesTable.id, purchaseId)).limit(1);
      if (!purchase) continue;

      const allPurchaseItems = await db
        .select()
        .from(purchaseItemsTable)
        .where(eq(purchaseItemsTable.purchaseId, purchaseId));

      const newTotalAmount = allPurchaseItems.reduce((sum, i) => sum + (parseFloat(String(i.subtotal ?? "0")) || 0), 0);
      const prevTotal = parseFloat(String(purchase.totalAmount ?? "0")) || 0;
      const currentPaid = parseFloat(String(purchase.paidAmount ?? "0")) || 0;
      const isKredit = purchase.paymentType === "kredit" || purchase.paymentType === "tempo";

      let newPaidAmount = currentPaid;
      if (!isKredit && prevTotal <= 0 && currentPaid <= 0) {
        newPaidAmount = newTotalAmount;
      }

      const newStatus = newTotalAmount > 0 && newPaidAmount >= newTotalAmount
        ? "lunas"
        : newPaidAmount > 0
          ? "partial"
          : "tempo";

      await db
        .update(purchasesTable)
        .set({
          totalAmount: String(newTotalAmount),
          paidAmount: String(newPaidAmount),
          status: newStatus,
          updatedAt: new Date(),
        })
        .where(eq(purchasesTable.id, purchaseId));

      summary.purchasesUpdated++;

      // Sinkronkan tabel Hutang (payables)
      const existingPayables = await db
        .select()
        .from(payablesTable)
        .where(eq(payablesTable.purchaseId, purchaseId));

      if (newStatus !== "lunas" && newTotalAmount > 0) {
        const payableStatus = newPaidAmount > 0 ? "partial" : "unpaid";
        if (existingPayables.length === 0) {
          await db.insert(payablesTable).values({
            purchaseId: purchase.id,
            supplierId: purchase.supplierId,
            totalAmount: String(newTotalAmount),
            paidAmount: String(newPaidAmount),
            status: payableStatus,
            dueDate: purchase.dueDate ?? null,
          });
        } else {
          await db
            .update(payablesTable)
            .set({
              totalAmount: String(newTotalAmount),
              paidAmount: String(newPaidAmount),
              status: payableStatus,
              updatedAt: new Date(),
            })
            .where(eq(payablesTable.purchaseId, purchaseId));
        }
        summary.payablesSynced++;
      } else if (newStatus === "lunas" && existingPayables.length > 0) {
        await db
          .update(payablesTable)
          .set({
            totalAmount: String(newTotalAmount),
            paidAmount: String(newPaidAmount),
            status: "paid",
            updatedAt: new Date(),
          })
          .where(eq(payablesTable.purchaseId, purchaseId));
        summary.payablesSynced++;
      }
    }
  }

  return summary;
}

router.get("/categories", async (req, res) => {
  const categories = await db
    .select({
      id: categoriesTable.id,
      name: categoriesTable.name,
      description: categoriesTable.description,
      primaryUnit: categoriesTable.primaryUnit,
      secondaryUnit: categoriesTable.secondaryUnit,
      costPricePerMeter: sql<number>`coalesce(${categoriesTable.costPricePerMeter}::numeric, 0)`.as("cost_price_per_meter"),
      pricePerMeter: sql<number>`coalesce(${categoriesTable.pricePerMeter}::numeric, 0)`.as("price_per_meter"),
      costPricePerRoll: sql<number | null>`${categoriesTable.costPricePerRoll}::numeric`.as("cost_price_per_roll"),
      pricePerRoll: sql<number | null>`${categoriesTable.pricePerRoll}::numeric`.as("price_per_roll"),
      createdAt: categoriesTable.createdAt,
      productCount: sql<number>`coalesce((select count(*) from ${productsTable} where ${productsTable.categoryId} = "categories"."id"), 0)::integer`.as("product_count"),
    })
    .from(categoriesTable)
    .orderBy(categoriesTable.name);
  res.json(categories);
});

// ─── GET /categories/export ─────────────────────────────────────────────────
router.get("/categories/export", async (req, res): Promise<void> => {
  try {
    const categories = await db
      .select({
        id: categoriesTable.id,
        name: categoriesTable.name,
        description: categoriesTable.description,
        primaryUnit: categoriesTable.primaryUnit,
        secondaryUnit: categoriesTable.secondaryUnit,
        costPricePerMeter: sql<number>`coalesce(${categoriesTable.costPricePerMeter}::numeric, 0)`.as("cost_price_per_meter"),
        pricePerMeter: sql<number>`coalesce(${categoriesTable.pricePerMeter}::numeric, 0)`.as("price_per_meter"),
        costPricePerRoll: sql<number | null>`${categoriesTable.costPricePerRoll}::numeric`.as("cost_price_per_roll"),
        pricePerRoll: sql<number | null>`${categoriesTable.pricePerRoll}::numeric`.as("price_per_roll"),
        productCount: sql<number>`coalesce((select count(*) from ${productsTable} where ${productsTable.categoryId} = "categories"."id"), 0)::integer`.as("product_count"),
      })
      .from(categoriesTable)
      .orderBy(categoriesTable.name);

    const rows: any[] = [];
    let rowNo = 1;

    for (const c of categories) {
      rows.push({
        "No": rowNo++,
        "Nama Kategori": c.name,
        "Satuan Utama": (c.primaryUnit || "METER").toUpperCase(),
        "Satuan Roll": (c.secondaryUnit || "ROLL").toUpperCase(),
        "Harga Beli": Number(c.costPricePerMeter || 0),
        "Harga Jual": Number(c.pricePerMeter || 0),
        "Harga Beli (Roll)": c.costPricePerRoll !== null ? Number(c.costPricePerRoll) : "",
        "Harga Jual (Roll)": c.pricePerRoll !== null ? Number(c.pricePerRoll) : "",
        "Jumlah Produk": Number(c.productCount || 0),
        "Deskripsi": c.description || "",
      });
    }

    const ws = XLSX.utils.json_to_sheet(rows);
    ws["!cols"] = [
      { wch: 6 },
      { wch: 30 },
      { wch: 14 },
      { wch: 14 },
      { wch: 16 },
      { wch: 16 },
      { wch: 18 },
      { wch: 18 },
      { wch: 15 },
      { wch: 35 },
    ];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Kategori");
    const filename = `Data_Kategori_${new Date().toISOString().slice(0, 10)}.xlsx`;
    const buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });

    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.send(buffer);
  } catch (err: any) {
    console.error("Export categories error:", err);
    res.status(500).json({ error: err.message || "Export kategori gagal" });
  }
});

// ─── POST /categories/preview-import ─────────────────────────────────────────
router.post("/categories/preview-import", async (req, res): Promise<void> => {
  try {
    const contentType = req.headers["content-type"] || "";
    if (!contentType.includes("multipart/form-data")) {
      res.status(400).json({ error: "Content-Type harus multipart/form-data" });
      return;
    }

    const busboy = (await import("busboy")).default;
    const bb = busboy({ headers: req.headers, limits: { fileSize: 10 * 1024 * 1024 } });
    const chunks: Buffer[] = [];
    let fileReceived = false;

    await new Promise<void>((resolve, reject) => {
      bb.on("file", (_f, file) => {
        fileReceived = true;
        file.on("data", (c: Buffer) => chunks.push(c));
        file.on("end", () => {});
        file.on("error", reject);
      });
      bb.on("finish", resolve);
      bb.on("error", reject);
      req.pipe(bb);
    });

    if (!fileReceived || chunks.length === 0) {
      res.status(400).json({ error: "File Excel tidak ditemukan" });
      return;
    }

    const buffer = Buffer.concat(chunks);
    const wb = XLSX.read(buffer, { type: "buffer" });

    let ws = wb.Sheets[wb.SheetNames[0]];
    for (const name of wb.SheetNames) {
      if (name.toLowerCase().includes("kategori") || name.toLowerCase().includes("category")) {
        ws = wb.Sheets[name];
        break;
      }
    }

    const rawRows: any[] = XLSX.utils.sheet_to_json(ws, { defval: "" });

    const getVal = (row: any, ...keys: string[]) => {
      for (const k of keys) {
        if (row[k] !== undefined && row[k] !== null && String(row[k]).trim() !== "") {
          return String(row[k]).trim();
        }
      }
      const rowKeys = Object.keys(row);
      for (const k of keys) {
        const found = rowKeys.find(rk => rk.trim().toLowerCase() === k.toLowerCase());
        if (found && row[found] !== undefined && row[found] !== null && String(row[found]).trim() !== "") {
          return String(row[found]).trim();
        }
      }
      return "";
    };

    if (rawRows.length === 0) {
      res.json({
        summary: { totalRows: 0, newCategories: 0, existingCategories: 0, zeroPriceCount: 0 },
        rows: []
      });
      return;
    }

    const allCategories = await db.select().from(categoriesTable);

    function cleanStr(s: string): string {
      return (s || "")
        .toLowerCase()
        .replace(/[_\-\.\,\/\(\)\[\]\+]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
    }

    function isSimilarName(nameA: string, nameB: string): boolean {
      const a = cleanStr(nameA);
      const b = cleanStr(nameB);
      if (!a || !b) return false;
      if (a === b) return true;
      if (a.replace(/\s/g, "") === b.replace(/\s/g, "")) return true;
      return false;
    }

    const previewRows: any[] = [];
    let newCategoriesCount = 0;
    let existingCategoriesCount = 0;
    let zeroPriceItemsCount = 0;

    let rowIndex = 0;
    for (const row of rawRows) {
      rowIndex++;
      const name = getVal(row, "Nama Kategori", "Nama", "Kategori", "Category", "Category Name");
      if (!name) continue;

      const rawUnit = getVal(row, "Satuan Utama", "Satuan", "Primary Unit", "Unit", "Unit Utama").toUpperCase();
      let primaryUnit = "METER";
      if (rawUnit.includes("YARD") || rawUnit.includes("YD")) primaryUnit = "YARD";
      else if (rawUnit.includes("KG") || rawUnit.includes("KILOGRAM")) primaryUnit = "KG";

      const secondaryUnit = getVal(row, "Satuan Roll", "Satuan Sekunder", "Secondary Unit") || "ROLL";

      const costPricePerMeter = parseFloat(getVal(row, "Harga Beli", "Harga Beli / Meter", "Harga Beli / Yard", "Modal").replace(",", ".")) || 0;
      const pricePerMeter = parseFloat(getVal(row, "Harga Jual", "Harga Jual / Meter", "Harga Jual / Yard", "Harga").replace(",", ".")) || 0;
      const costPricePerRoll = parseFloat(getVal(row, "Harga Beli (Roll)", "Harga Beli Roll", "Modal Roll").replace(",", ".")) || null;
      const pricePerRoll = parseFloat(getVal(row, "Harga Jual (Roll)", "Harga Jual Roll").replace(",", ".")) || null;
      const description = getVal(row, "Deskripsi", "Keterangan", "Description") || null;

      const existing = allCategories.find(c =>
        c.name.toLowerCase() === name.toLowerCase() ||
        cleanStr(c.name) === cleanStr(name) ||
        isSimilarName(c.name, name)
      );

      if (existing) existingCategoriesCount++;
      else newCategoriesCount++;

      if (costPricePerMeter === 0 || pricePerMeter === 0) zeroPriceItemsCount++;

      const warnings: string[] = [];
      const notes: string[] = [];
      if (costPricePerMeter === 0) warnings.push("Harga Beli (Modal) Rp 0");
      if (pricePerMeter === 0) warnings.push("Harga Jual Rp 0");
      if (existing) notes.push(`Kategori sudah ada ("${existing.name}") — harga & satuan akan diperbarui`);
      else notes.push("Kategori baru");

      const rowStatus: "ready" | "warning" = warnings.length > 0 ? "warning" : "ready";

      previewRows.push({
        rowNumber: rowIndex,
        name,
        categoryName: name,
        primaryUnit,
        secondaryUnit,
        costPricePerMeter,
        pricePerMeter,
        costPricePerRoll,
        pricePerRoll,
        description,
        isExisting: !!existing,
        matchedName: existing?.name,
        status: rowStatus,
        keterangan: [...warnings, ...notes]
      });
    }

    res.json({
      summary: {
        totalRows: previewRows.length,
        newCategories: newCategoriesCount,
        existingCategories: existingCategoriesCount,
        zeroPriceCount: zeroPriceItemsCount
      },
      rows: previewRows
    });
  } catch (err: any) {
    console.error("Preview categories import error:", err);
    res.status(500).json({ error: err.message || "Gagal memproses preview file Excel kategori" });
  }
});

// ─── POST /categories/import ────────────────────────────────────────────────
router.post("/categories/import", async (req, res): Promise<void> => {
  try {
    const contentType = req.headers["content-type"] || "";
    if (!contentType.includes("multipart/form-data")) {
      res.status(400).json({ error: "Content-Type harus multipart/form-data" });
      return;
    }

    const busboy = (await import("busboy")).default;
    const bb = busboy({ headers: req.headers, limits: { fileSize: 10 * 1024 * 1024 } });
    const chunks: Buffer[] = [];
    let fileReceived = false;

    await new Promise<void>((resolve, reject) => {
      bb.on("file", (_f, file) => {
        fileReceived = true;
        file.on("data", (c: Buffer) => chunks.push(c));
        file.on("end", () => {});
        file.on("error", reject);
      });
      bb.on("finish", resolve);
      bb.on("error", reject);
      req.pipe(bb);
    });

    if (!fileReceived || chunks.length === 0) {
      res.status(400).json({ error: "File Excel tidak ditemukan" });
      return;
    }

    const buffer = Buffer.concat(chunks);
    const wb = XLSX.read(buffer, { type: "buffer" });

    let ws = wb.Sheets[wb.SheetNames[0]];
    for (const name of wb.SheetNames) {
      if (name.toLowerCase().includes("kategori") || name.toLowerCase().includes("category")) {
        ws = wb.Sheets[name];
        break;
      }
    }

    const rawRows: any[] = XLSX.utils.sheet_to_json(ws, { defval: "" });

    const getVal = (row: any, ...keys: string[]) => {
      for (const k of keys) {
        if (row[k] !== undefined && row[k] !== null && String(row[k]).trim() !== "") {
          return String(row[k]).trim();
        }
      }
      const rowKeys = Object.keys(row);
      for (const k of keys) {
        const found = rowKeys.find(rk => rk.trim().toLowerCase() === k.toLowerCase());
        if (found && row[found] !== undefined && row[found] !== null && String(row[found]).trim() !== "") {
          return String(row[found]).trim();
        }
      }
      return "";
    };

    if (rawRows.length === 0) {
      res.json({ success: 0, created: 0, updated: 0, failed: 0, skipped: 0, message: "File kosong" });
      return;
    }

    let createdCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;
    const errors: string[] = [];

    const existingCategories = await db.select().from(categoriesTable);
    const categoryMap = new Map<string, typeof existingCategories[0]>();
    for (const c of existingCategories) {
      categoryMap.set(c.name.trim().toLowerCase(), c);
    }

    let totalSyncedProducts = 0;
    let totalSyncedPurchases = 0;

    for (let i = 0; i < rawRows.length; i++) {
      const row = rawRows[i];
      const rowIdx = i + 2;

      const name = getVal(row, "Nama Kategori", "Nama", "Kategori", "Category Name", "Category");
      if (!name) {
        skippedCount++;
        continue;
      }

      const description = getVal(row, "Deskripsi", "Description", "Keterangan", "Ket");
      
      const rawUnit = getVal(row, "Satuan Utama", "Satuan", "Unit", "Primary Unit");
      let primaryUnit = "METER";
      if (rawUnit) {
        const u = rawUnit.toUpperCase().trim();
        if (u.includes("YARD") || u === "YD") primaryUnit = "YARD";
        else if (u.includes("METER") || u === "M" || u === "MTR") primaryUnit = "METER";
        else primaryUnit = u;
      }

      const rawSecUnit = getVal(row, "Satuan Roll", "Satuan Tambahan", "Satuan Grosir", "Secondary Unit");
      const secondaryUnit = rawSecUnit ? rawSecUnit.toUpperCase().trim() : "ROLL";

      const rawCost = getVal(row, "Harga Beli", "Harga Beli (Satuan)", "Harga Beli / Meter", "Harga Beli / Yard", "Cost Price");
      const rawPrice = getVal(row, "Harga Jual", "Harga Jual (Satuan)", "Harga Jual / Meter", "Harga Jual / Yard", "Price");
      const rawCostRoll = getVal(row, "Harga Beli (Roll)", "Harga Beli Roll", "Cost Price Roll");
      const rawPriceRoll = getVal(row, "Harga Jual (Roll)", "Harga Jual Roll", "Price Roll");

      try {
        const key = name.toLowerCase();
        const existing = categoryMap.get(key);

        const updateData: any = {
          description: description || (existing ? existing.description : null),
          updatedAt: new Date(),
        };
        if (rawUnit || !existing) updateData.primaryUnit = primaryUnit;
        if (rawSecUnit || !existing) updateData.secondaryUnit = secondaryUnit;
        if (rawCost !== "") updateData.costPricePerMeter = String(parseFloat(rawCost.replace(',', '.')) || 0);
        if (rawPrice !== "") updateData.pricePerMeter = String(parseFloat(rawPrice.replace(',', '.')) || 0);
        if (rawCostRoll !== "") updateData.costPricePerRoll = String(parseFloat(rawCostRoll.replace(',', '.')) || 0);
        if (rawPriceRoll !== "") updateData.pricePerRoll = String(parseFloat(rawPriceRoll.replace(',', '.')) || 0);

        if (existing) {
          const prevPrices = {
            costPricePerMeter: parseFloat(String(existing.costPricePerMeter ?? "0")) || 0,
            pricePerMeter: parseFloat(String(existing.pricePerMeter ?? "0")) || 0,
          };
          await db
            .update(categoriesTable)
            .set(updateData)
            .where(eq(categoriesTable.id, existing.id));
          const syncRes = await syncCategoryPrices(existing.id, prevPrices);
          totalSyncedProducts += syncRes.productsUpdated;
          totalSyncedPurchases += syncRes.purchasesUpdated;
          updatedCount++;
        } else {
          const [newCat] = await db
            .insert(categoriesTable)
            .values({
              name,
              description: description || null,
              primaryUnit,
              secondaryUnit,
              costPricePerMeter: rawCost !== "" ? String(parseFloat(rawCost.replace(',', '.')) || 0) : "0",
              pricePerMeter: rawPrice !== "" ? String(parseFloat(rawPrice.replace(',', '.')) || 0) : "0",
              costPricePerRoll: rawCostRoll !== "" ? String(parseFloat(rawCostRoll.replace(',', '.')) || 0) : null,
              pricePerRoll: rawPriceRoll !== "" ? String(parseFloat(rawPriceRoll.replace(',', '.')) || 0) : null,
            })
            .returning();
          categoryMap.set(key, newCat);
          createdCount++;
        }
      } catch (err: any) {
        errors.push(`Baris ${rowIdx} (${name}): ${err.message || "Gagal disimpan"}`);
      }
    }

    broadcastRefresh();

    res.json({
      success: createdCount + updatedCount,
      created: createdCount,
      updated: updatedCount,
      skipped: skippedCount,
      failed: errors.length,
      syncedProducts: totalSyncedProducts,
      syncedPurchases: totalSyncedPurchases,
      errors: errors.slice(0, 10),
    });
  } catch (err: any) {
    console.error("Import categories error:", err);
    res.status(500).json({ error: err.message || "Gagal memproses file import" });
  }
});

router.post("/categories", async (req, res): Promise<void> => {
  const parsed = CreateCategoryBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.message }); return; }
  
  const insertData: any = {
    name: parsed.data.name,
    description: parsed.data.description || null,
    primaryUnit: (parsed.data.primaryUnit || "METER").toUpperCase(),
    secondaryUnit: (parsed.data.secondaryUnit || "ROLL").toUpperCase(),
    costPricePerMeter: parsed.data.costPricePerMeter !== undefined ? String(parsed.data.costPricePerMeter) : "0",
    pricePerMeter: parsed.data.pricePerMeter !== undefined ? String(parsed.data.pricePerMeter) : "0",
    costPricePerRoll: parsed.data.costPricePerRoll !== undefined && parsed.data.costPricePerRoll !== null ? String(parsed.data.costPricePerRoll) : null,
    pricePerRoll: parsed.data.pricePerRoll !== undefined && parsed.data.pricePerRoll !== null ? String(parsed.data.pricePerRoll) : null,
  };

  const [cat] = await db.insert(categoriesTable).values(insertData).returning();
  res.status(201).json({
    ...cat,
    costPricePerMeter: Number(cat.costPricePerMeter || 0),
    pricePerMeter: Number(cat.pricePerMeter || 0),
    costPricePerRoll: cat.costPricePerRoll !== null ? Number(cat.costPricePerRoll) : null,
    pricePerRoll: cat.pricePerRoll !== null ? Number(cat.pricePerRoll) : null,
    productCount: 0,
  });
});

router.get("/categories/:id", async (req, res): Promise<void> => {
  const id = parseInt(req.params.id);
  const [cat] = await db
    .select({
      id: categoriesTable.id,
      name: categoriesTable.name,
      description: categoriesTable.description,
      primaryUnit: categoriesTable.primaryUnit,
      secondaryUnit: categoriesTable.secondaryUnit,
      costPricePerMeter: sql<number>`coalesce(${categoriesTable.costPricePerMeter}::numeric, 0)`.as("cost_price_per_meter"),
      pricePerMeter: sql<number>`coalesce(${categoriesTable.pricePerMeter}::numeric, 0)`.as("price_per_meter"),
      costPricePerRoll: sql<number | null>`${categoriesTable.costPricePerRoll}::numeric`.as("cost_price_per_roll"),
      pricePerRoll: sql<number | null>`${categoriesTable.pricePerRoll}::numeric`.as("price_per_roll"),
      createdAt: categoriesTable.createdAt,
      productCount: sql<number>`coalesce((select count(*) from ${productsTable} where ${productsTable.categoryId} = "categories"."id"), 0)::integer`.as("product_count"),
    })
    .from(categoriesTable)
    .where(eq(categoriesTable.id, id));
  if (!cat) { res.status(404).json({ error: "Not found" }); return; }
  res.json(cat);
});

// ─── POST /categories/sync-all-prices ───────────────────────────────────────
router.post("/categories/sync-all-prices", async (_req, res): Promise<void> => {
  try {
    const allCats = await db.select().from(categoriesTable);
    const total: SyncSummary = {
      productsUpdated: 0,
      purchaseItemsUpdated: 0,
      purchasesUpdated: 0,
      payablesSynced: 0,
    };

    for (const cat of allCats) {
      const r = await syncCategoryPrices(cat.id);
      total.productsUpdated += r.productsUpdated;
      total.purchaseItemsUpdated += r.purchaseItemsUpdated;
      total.purchasesUpdated += r.purchasesUpdated;
      total.payablesSynced += r.payablesSynced;
    }

    if (total.productsUpdated > 0 || total.purchasesUpdated > 0) {
      broadcastRefresh();
    }

    res.json({ success: true, ...total });
  } catch (err: any) {
    console.error("Sync all category prices error:", err);
    res.status(500).json({ error: err.message || "Gagal menyinkronkan harga kategori" });
  }
});

router.patch("/categories/:id", async (req, res): Promise<void> => {
  const id = parseInt(req.params.id);
  const parsed = UpdateCategoryBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.message }); return; }

  const [beforeCat] = await db.select().from(categoriesTable).where(eq(categoriesTable.id, id)).limit(1);
  if (!beforeCat) { res.status(404).json({ error: "Not found" }); return; }

  const prevPrices = {
    costPricePerMeter: parseFloat(String(beforeCat.costPricePerMeter ?? "0")) || 0,
    pricePerMeter: parseFloat(String(beforeCat.pricePerMeter ?? "0")) || 0,
    costPricePerRoll: beforeCat.costPricePerRoll !== null ? parseFloat(String(beforeCat.costPricePerRoll)) : null,
    pricePerRoll: beforeCat.pricePerRoll !== null ? parseFloat(String(beforeCat.pricePerRoll)) : null,
  };
  
  const updateData: any = { updatedAt: new Date() };
  if (parsed.data.name !== undefined) updateData.name = parsed.data.name;
  if (parsed.data.description !== undefined) updateData.description = parsed.data.description;
  if (parsed.data.primaryUnit !== undefined) updateData.primaryUnit = parsed.data.primaryUnit.toUpperCase();
  if (parsed.data.secondaryUnit !== undefined) updateData.secondaryUnit = parsed.data.secondaryUnit.toUpperCase();
  if (parsed.data.costPricePerMeter !== undefined) updateData.costPricePerMeter = String(parsed.data.costPricePerMeter);
  if (parsed.data.pricePerMeter !== undefined) updateData.pricePerMeter = String(parsed.data.pricePerMeter);
  if (parsed.data.costPricePerRoll !== undefined) updateData.costPricePerRoll = parsed.data.costPricePerRoll !== null ? String(parsed.data.costPricePerRoll) : null;
  if (parsed.data.pricePerRoll !== undefined) updateData.pricePerRoll = parsed.data.pricePerRoll !== null ? String(parsed.data.pricePerRoll) : null;

  const [cat] = await db.update(categoriesTable).set(updateData).where(eq(categoriesTable.id, id)).returning();
  if (!cat) { res.status(404).json({ error: "Not found" }); return; }

  // Otomatis sinkronkan harga kategori ke Master Barang & Faktur Pembelian Rp 0 (+ Hutang)
  const syncSummary = await syncCategoryPrices(id, prevPrices);
  broadcastRefresh();
  
  res.json({
    ...cat,
    costPricePerMeter: Number(cat.costPricePerMeter || 0),
    pricePerMeter: Number(cat.pricePerMeter || 0),
    costPricePerRoll: cat.costPricePerRoll !== null ? Number(cat.costPricePerRoll) : null,
    pricePerRoll: cat.pricePerRoll !== null ? Number(cat.pricePerRoll) : null,
    productCount: 0,
    syncSummary,
  });
});

router.delete("/categories/:id", async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    await db.delete(categoriesTable).where(eq(categoriesTable.id, id));
    res.status(204).send();
  } catch (error: any) {
    res.status(400).json({ error: "Gagal menghapus kategori. Pastikan kategori tidak terpakai oleh barang." });
  }
});

export default router;
