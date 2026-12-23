"use strict";

(function () {
  // Jeedom déduplique les callbacks par leur source. Ne pas enfermer une instance
  // du widget dans le callback global : elle peut être dupliquée ou remplacée.
  function watch(element, id, callback) {
    if (!/^\d+$/.test(id)) return;
    element.dataset.lhcWatch = id;
    element.addEventListener("lhc:update", event => callback(event.detail));
    jeedom.cmd.addUpdateFunction(id, function (options) {
      document.querySelectorAll('.localhomeconnect-widget [data-lhc-watch="' + id + '"]').forEach(node => {
        node.dispatchEvent(new CustomEvent("lhc:update", { detail: options }));
      });
    });
  }

  function numeric(raw) {
    if (raw == null || String(raw).trim() === "") return null;
    const number = Number(String(raw).replace(",", "."));
    return Number.isFinite(number) ? number : null;
  }

  const language = String(window.jeeFrontEnd?.language || document.documentElement.lang || "").replace("_", "-");
  const locale = /^[a-z]{2,3}(-[a-z]{2})?$/i.test(language) ? language : undefined;
  const numbers = new Intl.NumberFormat(locale, { maximumFractionDigits: 12 });
  function formatted(raw, unit) {
    const n = numeric(raw);
    if (n === null) return "—";
    const factor = { s: 1, min: 60, h: 3600 }[unit];
    if (typeof factor === "number" && Number.isInteger(n * factor) && Math.abs(n * factor) >= 60) {
      const seconds = Math.abs(n * factor);
      const h = Math.floor(seconds / 3600);
      const m = Math.floor(seconds / 60) % 60;
      const s = seconds % 60;
      const pad = x => String(x).padStart(2, "0");
      return (n < 0 ? "−" : "") + (h ? h + " h " + pad(m) : m) + " min" + (s || !h ? " " + pad(s) + " s" : "");
    }
    return numbers.format(n) + (unit ? " " + unit : "");
  }

  function initializeSlider(slider) {
    const input = slider.querySelector("input");
    const feedback = slider.querySelector(".localhomeconnect-feedback");
    const buttons = slider.querySelectorAll("[data-step]");
    const min = Number(input.min), max = Number(input.max);
    const unit = slider.dataset.unit;
    const inline = slider.querySelector('[data-zone-role="target"]');
    const scale = slider.querySelectorAll(".localhomeconnect-scale span");
    scale[0].textContent = formatted(min, unit);
    scale[1].textContent = formatted(max, unit);
    let confirmed = numeric(slider.dataset.currentValue);
    let online = false, editing = false, timer = null;

    function paint(message) {
      const current = editing || timer !== null ? input.valueAsNumber : confirmed;
      const available = online && current !== null;
      const pct = available ? Math.max(0, Math.min(100, 100 * (current - min) / (max - min))) : 0;
      input.style.setProperty("--lhc-fill", pct + "%");
      input.classList.toggle("localhomeconnect-no-value", !available);
      input.setAttribute("aria-valuetext", available ? formatted(current, unit) : "—");
      input.disabled = !online || timer !== null;
      buttons.forEach(button => {
        button.disabled = input.disabled || current === null || (button.dataset.step === "1" ? current >= max : current <= min);
      });
      feedback.textContent = online ? message || (inline ? "" : formatted(confirmed, unit)) : "";
    }

    function reset(message) {
      window.clearTimeout(timer);
      timer = null;
      editing = false;
      input.value = confirmed === null ? min : confirmed;
      paint(message);
    }

    function submit() {
      if (!online || timer !== null) return;
      const requested = input.valueAsNumber;
      if (requested === confirmed || !input.validity.valid || !Number.isFinite(requested)) {
        reset();
        return;
      }
      editing = false;
      const timeout = window.setTimeout(() => reset(slider.dataset.timeout), 12000);
      timer = timeout;
      paint(slider.dataset.wait + " : " + formatted(requested, unit));
      // Seul le retour de la commande info confirme l'écriture, pas le succès AJAX.
      jeedom.cmd.execute({
        id: slider.getAttribute("data-cmd_id"), value: { slider: input.value },
        error: function () {
          if (timer === timeout) reset(slider.dataset.timeout);
        },
      });
    }

    input.addEventListener("input", function () {
      if (input.disabled) return;
      editing = true;
      paint(slider.dataset.preview + " : " + formatted(input.valueAsNumber, unit));
    });
    input.addEventListener("change", submit);
    input.addEventListener("pointercancel", () => { if (editing) reset(); });
    buttons.forEach(button => button.addEventListener("click", function () {
      if (button.disabled) return;
      if (button.dataset.step === "1") input.stepUp();
      else input.stepDown();
      submit();
    }));
    watch(slider, slider.getAttribute("data-state-cmd_id"), function (options) {
      confirmed = numeric(options.value !== undefined ? options.value : options.display_value);
      slider.dataset.currentValue = confirmed === null ? "" : confirmed;
      if (editing) return;
      // Une notification de l’ancienne valeur pendant l’envoi n’est pas un acquittement.
      if (timer !== null && confirmed !== input.valueAsNumber) return;
      reset();
    });
    return function (connected) {
      if (connected !== online || !connected) {
        online = connected;
        reset();
      }
    };
  }

  function initialize(widget) {
    if (widget.getAttribute("data-localhomeconnect-bound") === "1") return;
    widget.setAttribute("data-localhomeconnect-bound", "1");
    const health = widget.querySelector(".health");
    const connectedId = health?.getAttribute("data-cmd_id") || "";

    const sliders = Array.from(widget.querySelectorAll(".localhomeconnect-slider"), initializeSlider);
    function setConnectionState(online) {
      sliders.forEach(setOnline => setOnline(online));
      widget.querySelectorAll(".localhomeconnect-command-action").forEach(card => {
        card.toggleAttribute("inert", !online);
        card.classList.toggle("localhomeconnect-command-disabled", !online);
      });
      widget.setAttribute("data-online", online ? "true" : "false");
      widget.classList.toggle("localhomeconnect-offline", !online);
      const icon = health?.querySelector("i");
      if (health) {
        const titleAttribute = online ? "data-title-online" : "data-title-offline";
        health.setAttribute("data-title", health.getAttribute(titleAttribute) || "");
      }
      if (icon) icon.className = online ? "fas fa-link" : "fas fa-unlink";
    }

    widget.addEventListener("click", function (event) {
      const tab = event.target.closest(".localhomeconnect-tab");
      if (tab) {
        event.preventDefault();
        event.stopPropagation();
        const page = tab.getAttribute("data-page");
        widget.querySelectorAll(".localhomeconnect-tab").forEach(item => item.classList.toggle("active", item === tab));
        widget.querySelectorAll(".localhomeconnect-page").forEach(item => item.classList.toggle("active", item.getAttribute("data-page") === page));
        return;
      }
      const refresh = event.target.closest(".localhomeconnect-refresh");
      if (refresh) {
        event.preventDefault();
        jeedom.cmd.execute({ id: refresh.getAttribute("data-cmd_id") });
        return;
      }
      if (widget.getAttribute("data-online") !== "true" && event.target.closest(".localhomeconnect-command-action")) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    }, true);

    widget.addEventListener("change", function (event) {
      const toggle = event.target.closest(".localhomeconnect-toggle");
      if (!toggle || widget.dataset.online !== "true") return;
      const previous = !toggle.checked;
      const commandId = toggle.getAttribute(toggle.checked ? "data-on-cmd_id" : "data-off-cmd_id");
      toggle.disabled = true;
      jeedom.cmd.execute({
        id: commandId,
        success: function () { toggle.disabled = false; },
        error: function (error) {
          toggle.checked = previous;
          toggle.disabled = false;
          jeedomUtils.showAlert({ message: error.message || error, level: "danger" });
        },
      });
    });

    widget.querySelectorAll(".localhomeconnect-toggle").forEach(function (toggle) {
      const stateId = toggle.getAttribute("data-state-cmd_id");
      if (!stateId) return;
      watch(toggle, stateId, function (_options) {
        const value = typeof _options.value !== "undefined" ? _options.value : _options.display_value;
        toggle.checked = ["1", "true", "on", "enabled"].includes(String(value).toLowerCase());
      });
    });

    // Les commandes Jeedom conservent leur dernière mesure. Ne vider que
    // l'affichage du cycle, jamais les commandes ni leur historique.
    const states = Array.from(widget.querySelectorAll("[data-lhc-cycle-state]"));
    const cycleIdle = () => states.some(state => state.dataset.idle === "1");
    const cycleReadings = [];
    states.forEach(state => {
      const idleValues = JSON.parse(state.dataset.idleValues);
      watch(state, state.dataset.lhcCycleState, options => {
        const raw = options.value ?? options.display_value ?? "";
        const value = String(raw).trim().replace(/^BSH\.Common\.EnumType\.(?:Operation|Power)State\./i, "");
        state.dataset.idle = idleValues.includes(value) ? "1" : "0";
        if (cycleIdle()) cycleReadings.forEach(update => update({ value: null }));
      });
    });

    function watchReading(element, id, update) {
      if (!element.closest(".localhomeconnect-cycle-metric")) {
        watch(element, id, update);
        return;
      }
      cycleReadings.push(update);
      // La nouvelle mesure peut précéder l'état de marche dans le même lot.
      watch(element, id, options => {
        queueMicrotask(() => {
          if (!cycleIdle()) update(options);
        });
      });
    }

    widget.querySelectorAll(".localhomeconnect-progress").forEach(function (progress) {
      watchReading(progress, progress.getAttribute("data-progress-cmd_id"), function (options) {
        const value = numeric(options.value !== undefined ? options.value : options.display_value);
        progress.hidden = value === null;
        if (progress.hidden) {
          progress.removeAttribute("aria-valuenow");
          progress.querySelector("span").style.width = "0%";
          return;
        }
        const percent = Math.max(0, Math.min(100, value));
        progress.setAttribute("aria-valuenow", percent);
        progress.querySelector("span").style.width = percent + "%";
      });
    });

    function synchronizeZone(zone) {
      const state = (zone.querySelector('[data-zone-role="state"]')?.getAttribute("data-current-value") || "").toLowerCase();
      const power = (zone.querySelector('[data-zone-role="power"]')?.getAttribute("data-current-value") || "").toLowerCase();
      const combined = state + " " + power;
      const residual = /résid|resid|chaleur|heat/.test(combined);
      const inactiveState = /inactif|inactive|éteint|eteint|arrêt|arret|\boff\b|non sélectionnable|not selectable/.test(state);
      const inactivePower = power === "" || /^(?:0|—|-|éteint|eteint|arrêt|arret|off)$/.test(power.trim());
      const explicitlyActive = /actif|active|run|cours|maintien|boost|intensif/.test(combined);
      const active = !residual && (explicitlyActive || (!inactiveState && !inactivePower));
      zone.classList.toggle("is-active", active);
      zone.classList.toggle("is-idle", !active && !residual);
      zone.classList.toggle("has-residual-heat", residual);
      zone.querySelectorAll(".fa-hourglass-half").forEach(function (icon) {
        icon.classList.toggle("fa-spin", active);
      });
    }

    widget.querySelectorAll("[data-lhc-live-cmd]").forEach(function (element) {
      const isNumber = element.dataset.subtype === "numeric";
      function update(options) {
        const raw = options.value !== undefined ? options.value : options.display_value;
        const value = isNumber ? raw : options.display_value ?? raw;
        const text = value == null ? "" : String(value).trim();
        const unit = options.value === undefined && options.unit ? options.unit : element.dataset.unit;
        element.dataset.currentValue = text;
        element.textContent = isNumber ? formatted(text, unit) : text || "—";
        const zone = element.closest(".localhomeconnect-zone-card");
        if (zone) synchronizeZone(zone);
      }
      watchReading(element, element.getAttribute("data-lhc-live-cmd"), update);
      // Initialiser seulement la nouvelle instance : ne pas rediffuser un état
      // en cache aux autres tuiles qui suivent la même commande.
      update({ value: element.dataset.currentValue });
    });
    const operation = widget.querySelector('[data-feature$="OperationState"]');
    function syncOperatingState(rawValue) {
      const value = String(rawValue || "").toLowerCase();
      const active = /run|running|en cours|washing|lavage|rinsing|rinçage|spinning|essorage|drying|séchage|heating|cuisson|cleaning|nettoyage/.test(value);
      widget.querySelectorAll('.localhomeconnect-command-icon .fa-hourglass-half').forEach(function (icon) {
        icon.classList.toggle("fa-spin", active);
        icon.closest(".localhomeconnect-widget-command")?.classList.toggle("localhomeconnect-command-active", active);
      });
    }
    if (operation) {
      syncOperatingState(operation.getAttribute("data-current-value"));
      watch(operation, operation.getAttribute("data-cmd_id"), function (_options) {
        const value = typeof _options.value !== "undefined" ? _options.value : _options.display_value;
        operation.setAttribute("data-current-value", value == null ? "" : value);
        syncOperatingState(value);
      });
    }

    if (connectedId) {
      watch(health, connectedId, function (_options) {
        const online = Number(typeof _options.value !== "undefined" ? _options.value : _options.display_value) === 1;
        setConnectionState(online);
      });
    }
    setConnectionState(widget.getAttribute("data-online") === "true");
  }

  document.querySelectorAll(".localhomeconnect-widget").forEach(initialize);
})();
