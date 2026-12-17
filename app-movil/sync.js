const config = window.PRACTICE_SUPABASE_CONFIG || {};
const ACCOUNT_STORAGE_KEY = "mi-jornada-cuenta";
const PENDING_DELETES_KEY = "mi-jornada-eliminadas";
const SYNCED_IDS_KEY = "mi-jornada-ids-sincronizados";
const statusLabel = document.querySelector("#sync-status");
const syncForm = document.querySelector("#sync-form");
const emailInput = document.querySelector("#sync-email");
const passwordInput = document.querySelector("#sync-password");
const signInButton = document.querySelector("#sync-sign-in");
const signUpButton = document.querySelector("#sync-sign-up");
const signOutButton = document.querySelector("#sync-sign-out");

let supabase;
let currentUserId = null;
let syncQueue = Promise.resolve();

function setSyncStatus(message, isError = false) {
  statusLabel.textContent = message;
  statusLabel.classList.toggle("sync-error", isError);
  window.dispatchEvent(new CustomEvent("practice-sync-status", {
    detail: { message, isError }
  }));
}

function isConfigured() {
  return typeof config.url === "string"
    && /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(config.url)
    && typeof config.anonKey === "string"
    && config.anonKey.length > 0;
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

function getAccountIds(storageKey, userId) {
  const saved = localStorage.getItem(storageKey);
  if (saved === null) return [];
  const accounts = JSON.parse(saved);
  if (!accounts || typeof accounts !== "object" || Array.isArray(accounts)) {
    throw new Error("Los datos de sincronización local tienen un formato no válido.");
  }
  const ids = accounts[userId];
  if (ids === undefined) return [];
  if (!Array.isArray(ids) || !ids.every((id) => typeof id === "string")) {
    throw new Error("La lista local de sincronización tiene un formato no válido.");
  }
  return [...new Set(ids)];
}

function setAccountIds(storageKey, userId, ids) {
  const saved = localStorage.getItem(storageKey);
  const accounts = saved === null ? {} : JSON.parse(saved);
  if (!accounts || typeof accounts !== "object" || Array.isArray(accounts)) {
    throw new Error("Los datos de sincronización local tienen un formato no válido.");
  }
  accounts[userId] = [...new Set(ids)];
  localStorage.setItem(storageKey, JSON.stringify(accounts));
}

function queueSync(operation) {
  syncQueue = syncQueue.then(operation).catch((error) => {
    console.error("Error al sincronizar jornadas:", error);
    setSyncStatus("No se pudo sincronizar. Tus datos locales siguen guardados.", true);
  });
  return syncQueue;
}

async function synchronizeAccount(userId) {
  setSyncStatus("Sincronizando jornadas…");
  const { data: rows, error } = await supabase
    .from("practice_entries")
    .select("id, work_date, minutes, note, start_time, end_time, break_minutes")
    .eq("user_id", userId);
  if (error) throw error;

  const activeAccountId = localStorage.getItem(ACCOUNT_STORAGE_KEY);
  const pendingDeletes = getAccountIds(PENDING_DELETES_KEY, userId);
  if (pendingDeletes.length > 0) {
    const { error: deleteError } = await supabase
      .from("practice_entries")
      .delete()
      .eq("user_id", userId)
      .in("id", pendingDeletes);
    if (deleteError) throw deleteError;
  }
  const deletedIds = new Set(pendingDeletes);
  const remoteRows = rows.filter((row) => !deletedIds.has(row.id));
  const remoteIds = new Set(remoteRows.map((row) => row.id));
  const previouslySyncedIds = new Set(getAccountIds(SYNCED_IDS_KEY, userId));
  const localEntries = activeAccountId && activeAccountId !== userId
    ? []
    : window.practiceApp.getEntries();
  const mergedEntries = new Map(localEntries
    .filter((entry) => !deletedIds.has(entry.id)
      && (!previouslySyncedIds.has(entry.id) || remoteIds.has(entry.id)))
    .map((entry) => [entry.id, entry]));
  for (const row of remoteRows) mergedEntries.set(row.id, fromDatabaseRow(row));
  const entries = [...mergedEntries.values()];

  if (entries.length > 0) {
    const { error: saveError } = await supabase
      .from("practice_entries")
      .upsert(entries.map((entry) => toDatabaseRow(entry, userId)), { onConflict: "user_id,id" });
    if (saveError) throw saveError;
  }

  window.practiceApp.replaceEntries(entries);
  setAccountIds(PENDING_DELETES_KEY, userId, []);
  setAccountIds(SYNCED_IDS_KEY, userId, entries.map((entry) => entry.id));
  localStorage.setItem(ACCOUNT_STORAGE_KEY, userId);
  setSyncStatus("Sincronizado con tu cuenta.");
}

async function runSync(operation) {
  if (!currentUserId) return;
  const userId = currentUserId;
  return queueSync(() => operation(userId));
}

async function initializeSupabase() {
  signInButton.disabled = true;
  signUpButton.disabled = true;
  try {
    const { createClient } = await import("https://esm.sh/@supabase/supabase-js@2");
    supabase = createClient(config.url, config.anonKey);
    window.practiceSync = {
      upsert(entry) {
        return runSync(async (userId) => {
          setSyncStatus("Sincronizando jornada…");
          const { error } = await supabase
            .from("practice_entries")
            .upsert(toDatabaseRow(entry, userId), { onConflict: "user_id,id" });
          if (error) throw error;
          const syncedIds = getAccountIds(SYNCED_IDS_KEY, userId);
          setAccountIds(SYNCED_IDS_KEY, userId, [...syncedIds, entry.id]);
          setSyncStatus("Sincronizado con tu cuenta.");
        });
      },
      async remove(entryId) {
        const userId = currentUserId || localStorage.getItem(ACCOUNT_STORAGE_KEY);
        if (!userId) return;
        try {
          const pendingDeletes = getAccountIds(PENDING_DELETES_KEY, userId);
          setAccountIds(PENDING_DELETES_KEY, userId, [...pendingDeletes, entryId]);
        } catch (error) {
          console.error("No se pudo guardar la eliminación pendiente:", error);
          setSyncStatus("No se pudo preparar la sincronización de la eliminación.", true);
          return;
        }
        if (currentUserId !== userId) return;
        return queueSync(async () => {
          setSyncStatus("Sincronizando cambio…");
          const { error } = await supabase
            .from("practice_entries")
            .delete()
            .eq("user_id", userId)
            .eq("id", entryId);
          if (error) throw error;
          const syncedIds = getAccountIds(SYNCED_IDS_KEY, userId);
          setAccountIds(SYNCED_IDS_KEY, userId, syncedIds.filter((id) => id !== entryId));
          const pendingIds = getAccountIds(PENDING_DELETES_KEY, userId);
          setAccountIds(PENDING_DELETES_KEY, userId, pendingIds.filter((id) => id !== entryId));
          setSyncStatus("Sincronizado con tu cuenta.");
        });
      }
    };

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      currentUserId = session?.user?.id || null;
      emailInput.disabled = Boolean(currentUserId);
      passwordInput.disabled = Boolean(currentUserId);
      signInButton.hidden = Boolean(currentUserId);
      signUpButton.hidden = Boolean(currentUserId);
      signOutButton.hidden = !currentUserId;
      if (currentUserId) {
        window.setTimeout(() => {
          runSync((userId) => synchronizeAccount(userId));
        }, 0);
      } else if (event === "SIGNED_OUT") {
        setSyncStatus("Sesión cerrada. Tus registros locales se mantienen.");
      }
    });

    window.addEventListener("online", () => {
      if (currentUserId) void runSync((userId) => synchronizeAccount(userId));
    });
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && currentUserId) {
        void runSync((userId) => synchronizeAccount(userId));
      }
    });

    signOutButton.addEventListener("click", async () => {
      const { error } = await supabase.auth.signOut();
      if (error) setSyncStatus("No se pudo cerrar la sesión.", true);
    });

    syncForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      signInButton.disabled = true;
      signUpButton.disabled = true;
      try {
        const { error } = await supabase.auth.signInWithPassword({
          email: emailInput.value.trim(),
          password: passwordInput.value
        });
        if (error) throw error;
      } catch (error) {
        console.error("Error al iniciar sesión:", error);
        setSyncStatus("No se pudo iniciar sesión. Revisa tu correo, contraseña y la configuración.", true);
      } finally {
        signInButton.disabled = false;
        signUpButton.disabled = false;
      }
    });

    signUpButton.addEventListener("click", async () => {
      if (!syncForm.reportValidity()) return;
      signInButton.disabled = true;
      signUpButton.disabled = true;
      try {
        const { data, error } = await supabase.auth.signUp({
          email: emailInput.value.trim(),
          password: passwordInput.value
        });
        if (error) throw error;
        if (!data.session) {
          setSyncStatus("Cuenta creada. Confirma tu correo para poder iniciar sesión.");
        }
      } catch (error) {
        console.error("Error al crear la cuenta:", error);
        setSyncStatus("No se pudo crear la cuenta. Revisa tu correo y contraseña.", true);
      } finally {
        signInButton.disabled = false;
        signUpButton.disabled = false;
      }
    });

    void subscription;
    signInButton.disabled = false;
    signUpButton.disabled = false;
  } catch (error) {
    console.error("No se pudo cargar el servicio de sincronización:", error);
    setSyncStatus("No se pudo conectar con Supabase. Los registros siguen guardándose en este dispositivo.", true);
  }
}

if (isConfigured()) {
  setSyncStatus("Conectando con el servicio de sincronización…");
  void initializeSupabase();
} else {
  syncForm.hidden = true;
}
