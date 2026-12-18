const STORAGE_KEY = "mi-jornada-registros";
const GOAL_MINUTES = 360 * 60;

const form = document.querySelector("#hours-form");
const dateInput = document.querySelector("#work-date");
const datePicker = document.querySelector("#date-picker");
const dateTrigger = document.querySelector("#open-calendar");
const dateLabel = document.querySelector("#selected-date-label");
const calendarPopup = document.querySelector("#calendar-popup");
const calendarMonthLabel = document.querySelector("#calendar-month");
const calendarDays = document.querySelector("#calendar-days");
const startTimeInput = document.querySelector("#start-time");
const endTimeInput = document.querySelector("#end-time");
const breakInput = document.querySelector("#break-minutes");
const calculatedDuration = document.querySelector("#calculated-duration");
const noteInput = document.querySelector("#work-note");
const errorMessage = document.querySelector("#form-error");
const recordsList = document.querySelector("#records-list");
const emptyState = document.querySelector("#empty-state");
const entryCount = document.querySelector("#entry-count");
const completedHours = document.querySelector("#completed-hours");
const remainingHours = document.querySelector("#remaining-hours");
const progressPercent = document.querySelector("#progress-percent");
const progressFill = document.querySelector("#progress-fill");
const progressTrack = document.querySelector('[role="progressbar"]');
const weekRange = document.querySelector("#week-range");
const weekChart = document.querySelector("#week-chart");
const revealCards = document.querySelectorAll(".reveal-card");
const nextWeekButton = document.querySelector("#next-week");
let displayedMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
let weekOffset = 0;
let revealVisibilityInitialized = false;

const DAILY_TARGET_MINUTES = 8 * 60 + 30;

function isValidEntry(entry) {
  return entry
    && typeof entry.id === "string"
    && typeof entry.date === "string"
    && /^\d{4}-\d{2}-\d{2}$/.test(entry.date)
    && Number.isInteger(entry.minutes)
    && entry.minutes > 0
    && entry.minutes <= 24 * 60
    && typeof entry.note === "string"
    && ((entry.startTime === undefined && entry.endTime === undefined)
      || (typeof entry.startTime === "string" && /^\d{2}:\d{2}$/.test(entry.startTime)
        && typeof entry.endTime === "string" && /^\d{2}:\d{2}$/.test(entry.endTime)))
    && (entry.breakMinutes === undefined
      || (Number.isInteger(entry.breakMinutes) && entry.breakMinutes >= 0 && entry.breakMinutes < 24 * 60));
}

function loadEntries() {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved === null) return [];

  const entries = JSON.parse(saved);
  if (!Array.isArray(entries) || !entries.every(isValidEntry)) {
    throw new Error("Los registros guardados tienen un formato no válido.");
  }
  return entries;
}

let entries;
try {
  entries = loadEntries();
} catch (error) {
  entries = [];
  errorMessage.textContent = "No se pudieron leer tus jornadas guardadas. Los datos existentes no se han modificado.";
  errorMessage.hidden = false;
  console.error("Error al cargar las jornadas:", error);
}

function saveEntries() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
    return true;
  } catch (error) {
    errorMessage.textContent = "No se pudo guardar el cambio en este dispositivo. Revisa el espacio disponible del navegador.";
    errorMessage.hidden = false;
    console.error("Error al guardar las jornadas:", error);
    return false;
  }
}

function formatDuration(totalMinutes) {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return minutes === 0 ? `${hours} h` : `${hours} h ${minutes} min`;
}

function getShiftMinutes(startTime, endTime, breakMinutes) {
  const parsedStart = normalizeTimeValue(startTime);
  const parsedEnd = normalizeTimeValue(endTime);
  if (!parsedStart || !parsedEnd
      || !Number.isInteger(breakMinutes) || breakMinutes < 0 || breakMinutes >= 24 * 60) {
    return null;
  }
  const [startHour, startMinute] = parsedStart.split(":").map(Number);
  const [endHour, endMinute] = parsedEnd.split(":").map(Number);

  const start = startHour * 60 + startMinute;
  let end = endHour * 60 + endMinute;
  if (end === start) return null;
  if (end < start) end += 24 * 60;
  const duration = end - start - breakMinutes;
  return duration > 0 ? duration : null;
}

function normalizeTimeValue(value) {
  const trimmed = value.trim();
  let hour;
  let minute;
  const colonTime = trimmed.match(/^(\d{1,2}):(\d{1,2})$/);
  if (colonTime) {
    hour = Number(colonTime[1]);
    minute = Number(colonTime[2]);
  } else if (/^\d{3,4}$/.test(trimmed)) {
    const digits = trimmed.padStart(4, "0");
    hour = Number(digits.slice(0, 2));
    minute = Number(digits.slice(2));
  } else {
    return null;
  }

  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

function initializeTimePickers() {
  document.querySelectorAll("[data-time-picker]").forEach((picker) => {
    const input = picker.querySelector('input[type="hidden"]');
    const trigger = picker.querySelector(".time-picker-trigger");
    const display = picker.querySelector(".time-picker-value");
    const panel = picker.querySelector(".time-picker-popover");
    const hourSelect = picker.querySelector("[data-time-hour]");
    const minuteSelect = picker.querySelector("[data-time-minute]");
    const confirmButton = picker.querySelector("[data-time-confirm]");
    const cancelButton = picker.querySelector("[data-time-cancel]");

    for (let hour = 0; hour < 24; hour += 1) {
      const value = String(hour).padStart(2, "0");
      hourSelect.add(new Option(`${value} h`, value));
    }
    for (let minute = 0; minute < 60; minute += 1) {
      const value = String(minute).padStart(2, "0");
      minuteSelect.add(new Option(value, value));
    }

    function closePicker() {
      panel.hidden = true;
      picker.classList.remove("is-open");
      trigger.setAttribute("aria-expanded", "false");
    }

    trigger.addEventListener("click", () => {
      if (!panel.hidden) {
        closePicker();
        return;
      }

      const currentTime = normalizeTimeValue(input.value)
        || `${picker.dataset.defaultHour}:${picker.dataset.defaultMinute}`;
      const [hour, minute] = currentTime.split(":");
      hourSelect.value = hour;
      minuteSelect.value = minute;
      panel.hidden = false;
      picker.classList.add("is-open");
      trigger.setAttribute("aria-expanded", "true");
    });

    confirmButton.addEventListener("click", () => {
      input.value = `${hourSelect.value}:${minuteSelect.value}`;
      display.textContent = input.value;
      display.classList.add("has-time");
      input.dispatchEvent(new Event("input", { bubbles: true }));
      closePicker();
    });

    cancelButton.addEventListener("click", closePicker);
    picker.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !panel.hidden) {
        closePicker();
        trigger.focus();
      }
    });
    document.addEventListener("click", (event) => {
      if (!picker.contains(event.target)) closePicker();
    });
  });
}

function resetTimePickers() {
  document.querySelectorAll("[data-time-picker]").forEach((picker) => {
    picker.querySelector(".time-picker-value").textContent = "Elige hora";
    picker.querySelector(".time-picker-value").classList.remove("has-time");
    picker.querySelector(".time-picker-popover").hidden = true;
    picker.classList.remove("is-open");
    picker.querySelector(".time-picker-trigger").setAttribute("aria-expanded", "false");
  });
}

function updateCalculation() {
  const breakMinutes = breakInput.value === "" ? 0 : Number(breakInput.value);
  const duration = getShiftMinutes(startTimeInput.value, endTimeInput.value, breakMinutes);
  const hasStart = startTimeInput.value.trim() !== "";
  const hasEnd = endTimeInput.value.trim() !== "";
  let previewText = "Ingresa las horas";
  if (duration !== null) previewText = formatDuration(duration);
  else if (hasStart && hasEnd) previewText = "Revisa el horario";
  else if (hasStart || hasEnd) previewText = "Completa ambas horas";
  calculatedDuration.textContent = previewText;
  calculatedDuration.classList.toggle("calculation-invalid", duration === null && hasStart && hasEnd);
}

function formatDate(dateString) {
  return new Date(`${dateString}T12:00:00`).toLocaleDateString("es-ES", {
    weekday: "short",
    day: "numeric",
    month: "long",
    year: "numeric"
  });
}

function formatInputDate(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function updateDateLabel() {
  const chosenDate = new Date(`${dateInput.value}T12:00:00`);
  const formattedDate = chosenDate.toLocaleDateString("es-ES", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric"
  });
  dateLabel.textContent = formattedDate.charAt(0).toLocaleUpperCase("es-ES") + formattedDate.slice(1);
}

function renderCalendar() {
  const year = displayedMonth.getFullYear();
  const month = displayedMonth.getMonth();
  const monthText = displayedMonth.toLocaleDateString("es-ES", { month: "long", year: "numeric" });
  calendarMonthLabel.textContent = monthText.charAt(0).toLocaleUpperCase("es-ES") + monthText.slice(1);
  calendarDays.replaceChildren();

  const firstWeekday = (new Date(year, month, 1).getDay() + 6) % 7;
  for (let blank = 0; blank < firstWeekday; blank += 1) {
    const spacer = document.createElement("span");
    spacer.setAttribute("aria-hidden", "true");
    calendarDays.append(spacer);
  }

  const today = formatInputDate(new Date());
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  for (let day = 1; day <= daysInMonth; day += 1) {
    const currentDate = new Date(year, month, day);
    const dateString = formatInputDate(currentDate);
    const button = document.createElement("button");
    button.className = "calendar-day";
    button.type = "button";
    button.textContent = String(day);
    button.setAttribute("aria-label", currentDate.toLocaleDateString("es-ES", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric"
    }));
    button.setAttribute("aria-pressed", String(dateString === dateInput.value));
    if (dateString === dateInput.value) button.classList.add("is-selected");
    if (dateString === today) button.classList.add("is-today");
    button.addEventListener("click", () => {
      dateInput.value = dateString;
      updateDateLabel();
      closeCalendar();
    });
    calendarDays.append(button);
  }
}

function openCalendar() {
  const selectedDate = new Date(`${dateInput.value}T12:00:00`);
  displayedMonth = new Date(selectedDate.getFullYear(), selectedDate.getMonth(), 1);
  renderCalendar();
  calendarPopup.hidden = false;
  dateTrigger.setAttribute("aria-expanded", "true");
  const selectedDay = calendarDays.querySelector(".is-selected");
  (selectedDay || calendarDays.querySelector(".calendar-day")).focus();
}

function closeCalendar() {
  calendarPopup.hidden = true;
  dateTrigger.setAttribute("aria-expanded", "false");
}

function shiftCalendarMonth(offset) {
  displayedMonth = new Date(displayedMonth.getFullYear(), displayedMonth.getMonth() + offset, 1);
  renderCalendar();
}

function startOfWeek(offset = 0) {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() - ((date.getDay() + 6) % 7) + offset * 7);
  return date;
}

function renderWeeklyChart() {
  const weekStart = startOfWeek(weekOffset);
  const weekEnd = new Date(weekStart);
  weekEnd.setDate(weekEnd.getDate() + 6);
  const dateOptions = { day: "numeric", month: "short" };
  weekRange.textContent = `${weekStart.toLocaleDateString("es-ES", dateOptions)} – ${weekEnd.toLocaleDateString("es-ES", { ...dateOptions, year: "numeric" })}`;
  weekChart.replaceChildren();

  for (let dayOffset = 0; dayOffset < 7; dayOffset += 1) {
    const date = new Date(weekStart);
    date.setDate(date.getDate() + dayOffset);
    const dateString = formatInputDate(date);
    const minutes = entries
      .filter((entry) => entry.date === dateString)
      .reduce((sum, entry) => sum + entry.minutes, 0);

    const day = document.createElement("div");
    day.className = "chart-day";
    day.setAttribute("role", "listitem");
    day.setAttribute("aria-label", `${date.toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long" })}: ${formatDuration(minutes)} trabajadas`);

    const value = document.createElement("span");
    value.className = "chart-hours";
    value.textContent = formatDuration(minutes);
    const track = document.createElement("div");
    track.className = "chart-bar-track";
    track.setAttribute("aria-hidden", "true");
    const fill = document.createElement("div");
    fill.className = "chart-bar-fill";
    const fillHeight = Math.min(100, minutes / DAILY_TARGET_MINUTES * 100);
    fill.style.height = "0%";
    if (minutes > 0) fill.classList.add("has-progress");
    if (minutes > DAILY_TARGET_MINUTES) fill.classList.add("over-target");
    track.append(fill);

    const weekday = document.createElement("span");
    weekday.className = "chart-weekday";
    weekday.textContent = date.toLocaleDateString("es-ES", { weekday: "short" }).replace(".", "");
    const dayNumber = document.createElement("span");
    dayNumber.className = "chart-date";
    dayNumber.textContent = String(date.getDate());
    day.append(value, track, weekday, dayNumber);
    weekChart.append(day);
    requestAnimationFrame(() => {
      fill.style.height = `${fillHeight}%`;
    });
  }

  nextWeekButton.disabled = weekOffset >= 0;
}

function updateRevealCardVisibility() {
  for (const card of revealCards) {
    const bounds = card.getBoundingClientRect();
    const hasEnteredViewport = bounds.top < window.innerHeight - 40;
    const isInView = card.classList.contains("reveal-on-top")
      ? hasEnteredViewport && bounds.top > 40
      : hasEnteredViewport && bounds.bottom > 40;
    if (!revealVisibilityInitialized) {
      card.classList.add("reveal-pending");
      if (isInView) card.classList.add("reveal-ready", "is-visible");
      continue;
    }

    card.classList.add("reveal-ready");
    card.classList.toggle("is-visible", isInView);
  }
  revealVisibilityInitialized = true;
}

let revealVisibilityUpdatePending = false;
function scheduleRevealVisibilityUpdate() {
  if (revealVisibilityUpdatePending) return;
  revealVisibilityUpdatePending = true;
  requestAnimationFrame(() => {
    revealVisibilityUpdatePending = false;
    updateRevealCardVisibility();
  });
}

function render() {
  const totalMinutes = entries.reduce((sum, entry) => sum + entry.minutes, 0);
  const remainingMinutes = Math.max(0, GOAL_MINUTES - totalMinutes);
  const percentage = Math.min(100, Math.round(totalMinutes / GOAL_MINUTES * 100));
  completedHours.textContent = formatDuration(totalMinutes);
  remainingHours.textContent = formatDuration(remainingMinutes);
  progressPercent.textContent = `${percentage}% completado`;
  progressFill.style.width = `${percentage}%`;
  progressTrack.setAttribute("aria-valuenow", String(Math.min(360, totalMinutes / 60)));

  const sortedEntries = [...entries].sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
  recordsList.replaceChildren();
  emptyState.hidden = sortedEntries.length > 0;
  entryCount.textContent = sortedEntries.length === 0
    ? "Todavía no hay jornadas"
    : `${sortedEntries.length} ${sortedEntries.length === 1 ? "jornada registrada" : "jornadas registradas"}`;

  for (const entry of sortedEntries) {
    const row = document.createElement("article");
    row.className = "record-row";

    const main = document.createElement("div");
    main.className = "record-main";
    const tile = document.createElement("div");
    tile.className = "date-tile";
    tile.setAttribute("aria-hidden", "true");
    const day = document.createElement("span");
    day.className = "date-day";
    day.textContent = String(Number(entry.date.slice(8, 10)));
    const month = document.createElement("span");
    month.className = "date-month";
    month.textContent = new Date(`${entry.date}T12:00:00`).toLocaleDateString("es-ES", { month: "short" });
    tile.append(day, month);

    const info = document.createElement("div");
    info.className = "record-info";
    const date = document.createElement("p");
    date.className = "record-date";
    date.textContent = formatDate(entry.date);
    info.append(date);
    if (entry.note) {
      const note = document.createElement("p");
      note.className = "record-note";
      note.textContent = entry.note;
      info.append(note);
    }
    if (entry.startTime && entry.endTime) {
      const shiftDetails = document.createElement("p");
      shiftDetails.className = "record-note";
      const breakDetails = entry.breakMinutes > 0 ? ` · ${entry.breakMinutes} min de descanso` : "";
      shiftDetails.textContent = `Entrada ${entry.startTime} · salida ${entry.endTime}${breakDetails}`;
      info.append(shiftDetails);
    }
    main.append(tile, info);

    const trailing = document.createElement("div");
    trailing.className = "record-trailing";
    const duration = document.createElement("span");
    duration.className = "record-duration";
    duration.textContent = formatDuration(entry.minutes);
    const remove = document.createElement("button");
    remove.className = "delete-button";
    remove.type = "button";
    remove.textContent = "×";
    remove.setAttribute("aria-label", `Eliminar jornada del ${formatDate(entry.date)}`);
    remove.addEventListener("click", () => {
      const previousEntries = entries;
      entries = entries.filter((item) => item.id !== entry.id);
      if (saveEntries()) {
        render();
        void window.practiceSync?.remove(entry.id);
      }
      else entries = previousEntries;
    });
    trailing.append(duration, remove);
    row.append(main, trailing);
    recordsList.append(row);
  }
  renderWeeklyChart();
}

function setToday() {
  const today = new Date();
  dateInput.value = formatInputDate(today);
  updateDateLabel();
}

dateTrigger.addEventListener("click", () => {
  if (calendarPopup.hidden) openCalendar();
  else closeCalendar();
});
document.querySelector("#previous-month").addEventListener("click", () => shiftCalendarMonth(-1));
document.querySelector("#next-month").addEventListener("click", () => shiftCalendarMonth(1));
document.querySelector("#choose-today").addEventListener("click", () => {
  dateInput.value = formatInputDate(new Date());
  updateDateLabel();
  closeCalendar();
});
document.addEventListener("click", (event) => {
  if (!datePicker.contains(event.target)) closeCalendar();
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !calendarPopup.hidden) {
    closeCalendar();
    dateTrigger.focus();
  }
});

function normalizeTimeField(input) {
  const normalized = normalizeTimeValue(input.value);
  if (normalized) input.value = normalized;
  updateCalculation();
}

initializeTimePickers();
startTimeInput.addEventListener("input", updateCalculation);
endTimeInput.addEventListener("input", updateCalculation);
startTimeInput.addEventListener("blur", () => normalizeTimeField(startTimeInput));
endTimeInput.addEventListener("blur", () => normalizeTimeField(endTimeInput));
breakInput.addEventListener("input", updateCalculation);
document.querySelector("#previous-week").addEventListener("click", () => {
  weekOffset -= 1;
  renderWeeklyChart();
});
nextWeekButton.addEventListener("click", () => {
  if (weekOffset < 0) weekOffset += 1;
  renderWeeklyChart();
});

form.addEventListener("submit", (event) => {
  event.preventDefault();
  errorMessage.hidden = true;

  const breakMinutes = breakInput.value === "" ? 0 : Number(breakInput.value);
  const normalizedStartTime = normalizeTimeValue(startTimeInput.value);
  const normalizedEndTime = normalizeTimeValue(endTimeInput.value);
  const totalMinutes = getShiftMinutes(normalizedStartTime || "", normalizedEndTime || "", breakMinutes);
  if (!dateInput.value || totalMinutes === null) {
    errorMessage.textContent = "Revisa las horas en formato 24 h y el descanso; debe quedar al menos un minuto trabajado.";
    errorMessage.hidden = false;
    return;
  }

  const entry = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    date: dateInput.value,
    minutes: totalMinutes,
    note: noteInput.value.trim(),
    startTime: normalizedStartTime,
    endTime: normalizedEndTime,
    breakMinutes
  };
  entries = [...entries, entry];
  if (!saveEntries()) {
    entries = entries.filter((item) => item.id !== entry.id);
    return;
  }
  void window.practiceSync?.upsert(entry);
  form.reset();
  resetTimePickers();
  setToday();
  updateCalculation();
  render();
});

window.practiceApp = {
  getEntries() {
    return [...entries];
  },
  replaceEntries(nextEntries) {
    if (!Array.isArray(nextEntries) || !nextEntries.every(isValidEntry)) {
      throw new Error("La sincronización devolvió jornadas con un formato no válido.");
    }
    const previousEntries = entries;
    entries = nextEntries;
    if (!saveEntries()) {
      entries = previousEntries;
      throw new Error("No se pudieron guardar localmente las jornadas sincronizadas.");
    }
    render();
  }
};

setToday();
updateCalculation();
render();
updateRevealCardVisibility();
window.addEventListener("scroll", scheduleRevealVisibilityUpdate, { passive: true });
window.addEventListener("resize", scheduleRevealVisibilityUpdate);
if ("serviceWorker" in navigator && location.protocol === "https:") {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch((error) => {
      console.error("No se pudo habilitar el funcionamiento sin conexión:", error);
    });
  });
}
