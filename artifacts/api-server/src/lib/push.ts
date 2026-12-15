import webpush from "web-push";
import { db } from "@workspace/db";
import { pushSubscriptionsTable, usersTable, settingsTable } from "@workspace/db";
import { eq, inArray } from "drizzle-orm";
import { logger } from "./logger";

// Inisialisasi VAPID (Otomatis dari .env / docker.env, atau auto-generate & simpan permanen di PostgreSQL)
let cachedVapidPublicKey = (process.env.VAPID_PUBLIC_KEY || "").trim();
let cachedVapidPrivateKey = (process.env.VAPID_PRIVATE_KEY || "").trim();
const vapidSubject = (process.env.VAPID_SUBJECT || "mailto:owner@vocpos.com").trim();
let vapidInitialized = false;

if (cachedVapidPublicKey && cachedVapidPrivateKey) {
  webpush.setVapidDetails(vapidSubject, cachedVapidPublicKey, cachedVapidPrivateKey);
  vapidInitialized = true;
}

export async function ensureVapidKeys(): Promise<{ publicKey: string; privateKey: string }> {
  if (vapidInitialized && cachedVapidPublicKey && cachedVapidPrivateKey) {
    return { publicKey: cachedVapidPublicKey, privateKey: cachedVapidPrivateKey };
  }

  // 1. Cek env variable (jika di-set di .env / docker.env)
  const envPub = (process.env.VAPID_PUBLIC_KEY || "").trim();
  const envPriv = (process.env.VAPID_PRIVATE_KEY || "").trim();
  if (envPub && envPriv) {
    cachedVapidPublicKey = envPub;
    cachedVapidPrivateKey = envPriv;
    webpush.setVapidDetails(vapidSubject, cachedVapidPublicKey, cachedVapidPrivateKey);
    vapidInitialized = true;
    return { publicKey: cachedVapidPublicKey, privateKey: cachedVapidPrivateKey };
  }

  // 2. Jika belum ada di docker.env, ambil atau auto-generate permanen di PostgreSQL settingsTable
  try {
    const existingPub = await db.select().from(settingsTable).where(eq(settingsTable.key, "vapid_public_key")).limit(1);
    const existingPriv = await db.select().from(settingsTable).where(eq(settingsTable.key, "vapid_private_key")).limit(1);

    if (existingPub.length > 0 && existingPriv.length > 0 && existingPub[0].value?.trim() && existingPriv[0].value?.trim()) {
      cachedVapidPublicKey = existingPub[0].value.trim();
      cachedVapidPrivateKey = existingPriv[0].value.trim();
    } else {
      const generated = webpush.generateVAPIDKeys();
      cachedVapidPublicKey = generated.publicKey;
      cachedVapidPrivateKey = generated.privateKey;

      await db
        .insert(settingsTable)
        .values({
          key: "vapid_public_key",
          value: cachedVapidPublicKey,
          description: "Auto-generated Web Push VAPID Public Key",
        })
        .onConflictDoUpdate({
          target: settingsTable.key,
          set: { value: cachedVapidPublicKey, updatedAt: new Date() },
        });

      await db
        .insert(settingsTable)
        .values({
          key: "vapid_private_key",
          value: cachedVapidPrivateKey,
          description: "Auto-generated Web Push VAPID Private Key",
        })
        .onConflictDoUpdate({
          target: settingsTable.key,
          set: { value: cachedVapidPrivateKey, updatedAt: new Date() },
        });

      logger.info("Auto-generated & persisted Web Push VAPID keys in PostgreSQL");
    }

    webpush.setVapidDetails(vapidSubject, cachedVapidPublicKey, cachedVapidPrivateKey);
    vapidInitialized = true;
    return { publicKey: cachedVapidPublicKey, privateKey: cachedVapidPrivateKey };
  } catch (err) {
    logger.error(err, "Gagal inisialisasi VAPID keys dari database");
    return { publicKey: cachedVapidPublicKey, privateKey: cachedVapidPrivateKey };
  }
}

export const pushService = {
  async saveSubscription(userId: number, subscriptionDto: any) {
    try {
      // Cek apakah endpoint sudah ada
      const existing = await db
        .select()
        .from(pushSubscriptionsTable)
        .where(eq(pushSubscriptionsTable.endpoint, subscriptionDto.endpoint))
        .limit(1);

      if (existing.length > 0) {
        // Update user ID
        await db
          .update(pushSubscriptionsTable)
          .set({ userId })
          .where(eq(pushSubscriptionsTable.endpoint, subscriptionDto.endpoint));
      } else {
        // Create new
        await db.insert(pushSubscriptionsTable).values({
          userId,
          endpoint: subscriptionDto.endpoint,
          p256dh: subscriptionDto.keys.p256dh,
          auth: subscriptionDto.keys.auth,
        });
      }
      return true;
    } catch (error) {
      logger.error(error, "Gagal menyimpan subscription");
      throw error;
    }
  },

  async sendNotificationToAdmins(title: string, body: string, url: string = "/") {
    try {
      await ensureVapidKeys();
      // Dapatkan semua admin
      const admins = await db.select().from(usersTable).where(eq(usersTable.role, "admin"));
      const adminIds = admins.map((a) => a.id);

      if (adminIds.length === 0) return;

      // Cari subscription mereka
      const subs = await db
        .select()
        .from(pushSubscriptionsTable)
        .where(inArray(pushSubscriptionsTable.userId, adminIds));

      if (subs.length === 0) return;

      // Get dynamic app name
      let appName = "EnkaTextile";
      try {
        const appNameSetting = await db.select().from(settingsTable).where(eq(settingsTable.key, "app_name")).limit(1);
        if (appNameSetting.length > 0) {
          appName = appNameSetting[0].value;
        }
      } catch (e) {
        logger.error("Failed to get app name setting for push notification");
      }
      
      const dynamicTitle = `${appName} - ${title}`;

      const payload = JSON.stringify({
        notification: {
          title: dynamicTitle,
          body,
          icon: "/icon-192.png",
          badge: "/icon-192.png",
          data: { url }
        }
      });

      const promises = subs.map(async (sub) => {
        try {
          await webpush.sendNotification(
            {
              endpoint: sub.endpoint,
              keys: { p256dh: sub.p256dh, auth: sub.auth },
            },
            payload
          );
        } catch (error: any) {
          if (error.statusCode === 410 || error.statusCode === 404) {
            // Subscription expired, hapus dari db
            await db.delete(pushSubscriptionsTable).where(eq(pushSubscriptionsTable.id, sub.id));
          } else {
            logger.error(`Gagal kirim push ke ${sub.id}:`, error);
          }
        }
      });

      await Promise.all(promises);
    } catch (error) {
      logger.error(error, "Error broadcast push notification");
    }
  },

  /**
   * Kirim OTP retur ke semua admin.
   * @returns true jika berhasil kirim ke setidaknya 1 subscriber, false jika tidak ada subscriber.
   */
  async sendReturnOtpNotification(otp: string, remainingMin: number, isReuse: boolean): Promise<boolean> {
    try {
      await ensureVapidKeys();
      const admins = await db.select().from(usersTable).where(eq(usersTable.role, "admin"));
      const adminIds = admins.map((a) => a.id);

      if (adminIds.length === 0) return false;

      const subs = await db
        .select()
        .from(pushSubscriptionsTable)
        .where(inArray(pushSubscriptionsTable.userId, adminIds));

      if (subs.length === 0) return false;

      // Get dynamic app name
      let appName = "EnkaTextile";
      try {
        const appNameSetting = await db.select().from(settingsTable).where(eq(settingsTable.key, "app_name")).limit(1);
        if (appNameSetting.length > 0) appName = appNameSetting[0].value;
      } catch (e) { /* ignore */ }

      const title = isReuse
        ? `${appName} - ⚠️ Permintaan OTP Retur Baru`
        : `${appName} - 🔐 Kode OTP Retur`;

      const body = `Kode OTP: ${otp}  (berlaku ${remainingMin} menit lagi)`;

      const payload = JSON.stringify({
        notification: {
          title,
          body,
          icon: "/favicon.svg",
          badge: "/favicon.svg",
          vibrate: [200, 100, 200],
          requireInteraction: true,
          data: { url: "/retur" },
          actions: [
            { action: "open", title: "Buka Aplikasi" },
          ]
        }
      });

      const promises = subs.map(async (sub) => {
        try {
          await webpush.sendNotification(
            { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
            payload
          );
        } catch (error: any) {
          if (error.statusCode === 410 || error.statusCode === 404) {
            await db.delete(pushSubscriptionsTable).where(eq(pushSubscriptionsTable.id, sub.id));
          } else {
            logger.error(`Gagal kirim push OTP ke ${sub.id}:`, error);
          }
        }
      });

      await Promise.all(promises);
      return true;
    } catch (error) {
      logger.error(error, "Error sending return OTP notification");
      return false;
    }
  },

  /**
   * Kirim notifikasi peringatan lisensi akan berakhir ke semua admin.
   * Dipanggil oleh background scheduler setiap hari jika daysLeft <= 7.
   */
  async sendLicenseExpiryNotification(daysLeft: number, storeName: string): Promise<boolean> {
    try {
      await ensureVapidKeys();
      const admins = await db.select().from(usersTable).where(eq(usersTable.role, "admin"));
      const adminIds = admins.map((a) => a.id);
      if (adminIds.length === 0) return false;

      const subs = await db
        .select()
        .from(pushSubscriptionsTable)
        .where(inArray(pushSubscriptionsTable.userId, adminIds));
      if (subs.length === 0) return false;

      let appName = "EnkaTextile";
      try {
        const appNameSetting = await db.select().from(settingsTable).where(eq(settingsTable.key, "app_name")).limit(1);
        if (appNameSetting.length > 0) appName = appNameSetting[0].value;
      } catch (e) { /* ignore */ }

      const urgencyEmoji = daysLeft <= 2 ? "🚨" : daysLeft <= 4 ? "⚠️" : "🔔";
      const title = `${urgencyEmoji} Lisensi Akan Berakhir - ${appName}`;
      const body = `Lisensi ${storeName} akan berakhir dalam ${daysLeft} hari. Segera perpanjang sekarang!`;

      const payload = JSON.stringify({
        notification: {
          title,
          body,
          icon: "/favicon.svg",
          badge: "/favicon.svg",
          vibrate: daysLeft <= 2 ? [300, 100, 300, 100, 300] : [200, 100, 200],
          requireInteraction: true,
          data: { url: "/pos/pengaturan" },
          actions: [{ action: "open", title: "Buka Pengaturan" }]
        }
      });

      const promises = subs.map(async (sub) => {
        try {
          await webpush.sendNotification(
            { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
            payload
          );
        } catch (error: any) {
          if (error.statusCode === 410 || error.statusCode === 404) {
            await db.delete(pushSubscriptionsTable).where(eq(pushSubscriptionsTable.id, sub.id));
          }
        }
      });

      await Promise.all(promises);
      return true;
    } catch (error) {
      logger.error(error, "Error sending license expiry notification");
      return false;
    }
  },
};
