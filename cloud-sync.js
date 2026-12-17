const syncConfig = window.PRACTICE_SUPABASE_CONFIG || {};
const ACCOUNT_STORAGE_KEY = "mi-jornada-cuenta";
const savedLabel = document.querySelector("#saved-label");
const savedLabelText = savedLabel.lastChild;

let syncClient;
let currentUserId = null;
let syncQueue = Promise.resolve();

function setSyncStatus(message, isError = false) {
  savedLabelText.textContent = ` ${message}`;
  savedLabel.title = message;
  savedLabel.setAttribute("aria-label", message);
  savedLabel.classList.toggle("sync-error", isError);
}

function isConfigured() {
  return typeof syncConfig.url === "string"
    && /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(syncConfig.url)
    && typeof syncConfig.anonKey === "string"
    && syncConfig.anonKey.length > 0;
}

function toDatabaseRow(entry, userId) {
  return {
    user_id: userId,
    id: entry.id,
    work_date: entry.date,
    minutes: entry.minutes,
    note: entry.note,
    start_time: entry.startTime || null,
    end_time: entry.endTime || null,
    break_minutes: entry.breakMinutes || 0
  };
}

function fromDatabaseRow(row) {
  return {
    id: row.id,
    date: row.work_date,
    minutes: row.minutes,
    note: row.note,
    ...(row.start_time && row.end_time
      ? { startTime: row.start_time, endTime: row.end_time, breakMinutes: row.break_minutes }
      : {})
  };
}

function queueSync(operation) {
  syncQueue = syncQueue.then(operation).catch((error) => {
    console.error("Error al sincronizar jornadas:", error);
    setSyncStatus("Error de sincronización; tus datos siguen guardados localmente.", true);
  });
  return syncQueue;
}

async function synchronizeAccount(userId) {
  setSyncStatus("Sincronizando jornadas…");
  const { data: rows, error } = await syncClient
    .from("practice_entries")
    .select("id, work_date, minutes, note, start_time, end_time, break_minutes")
    .eq("user_id", userId);
  if (error) throw error;

  const activeAccountId = localStorage.getItem(ACCOUNT_STORAGE_KEY);
  const localEntries = activeAccountId && activeAccountId !== userId
    ? []
    : window.practiceApp.getEntries();
  const mergedEntries = new Map(localEntries.map((entry) => [entry.id, entry]));
  for (const row of rows) mergedEntries.set(row.id, fromDatabaseRow(row));
  const entries = [...mergedEntries.values()];

  if (entries.length > 0) {
    const { error: saveError } = await syncClient
      .from("practice_entries")
      .upsert(entries.map((entry) => toDatabaseRow(entry, userId)), { onConflict: "user_id,id" });
    if (saveError) throw saveError;
  }

  window.practiceApp.replaceEntries(entries);
  localStorage.setItem(ACCOUNT_STORAGE_KEY, userId);
  setSyncStatus("Sincronizado con Supabase.");
}

function runSync(operation) {
  if (!currentUserId) return;
  const userId = currentUserId;
  syncQueue = syncQueue.then(() => operation(userId)).catch((error) => {
    console.error("Error al sincronizar jornadas:", error);
    setSyncStatus("Error de sincronización; tus datos siguen guardados localmente.", true);
  });
  return syncQueue;
}

async function initializeSync() {
  try {
    const { createClient } = await import("https://esm.sh/@supabase/supabase-js@2");
    syncClient = createClient(syncConfig.url, syncConfig.anonKey);
    window.practiceSync = {
      upsert(entry) {
        return runSync(async (userId) => {
          setSyncStatus("Sincronizando jornada…");
          const { error } = await syncClient
            .from("practice_entries")
            .upsert(toDatabaseRow(entry, userId), { onConflict: "user_id,id" });
          if (error) throw error;
          setSyncStatus("Sincronizado con Supabase.");
        });
      },
      remove(entryId) {
        return runSync(async (userId) => {
          setSyncStatus("Sincronizando cambio…");
          const { error } = await syncClient
            .from("practice_entries")
            .delete()
            .eq("user_id", userId)
            .eq("id", entryId);
          if (error) throw error;
          setSyncStatus("Sincronizado con Supabase.");
        });
      }
    };

    syncClient.auth.onAuthStateChange((event, session) => {
      currentUserId = session?.user?.id || null;
      if (currentUserId) {
        window.setTimeout(() => {
          runSync((userId) => synchronizeAccount(userId));
        }, 0);
      } else if (event === "SIGNED_OUT") {
        setSyncStatus("Sesión cerrada; guardado en este dispositivo.");
      }
    });

    window.addEventListener("online", () => {
      if (currentUserId) void runSync((userId) => synchronizeAccount(userId));
    });
  } catch (error) {
    console.error("No se pudo iniciar la sincronización:", error);
    setSyncStatus("No se pudo conectar; guardado en este dispositivo.", true);
  }
}

if (isConfigured()) {
  setSyncStatus("Conectando con Supabase…");
  void initializeSync();
}
