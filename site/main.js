/* ==========================================================================
   LUMEN — story controller (prototype)
   Scroll -> normalized progress -> CSS custom properties.
   No framework, no build step.
   ========================================================================== */

(() => {
  "use strict";

  const clamp = (v, min = 0, max = 1) => Math.min(max, Math.max(min, v));
  const smoothstep = (t) => {
    const x = clamp(t);
    return x * x * (3 - 2 * x);
  };
  const easeOutCubic = (t) => 1 - Math.pow(1 - clamp(t), 3);
  const local = (p, start, end) => clamp((p - start) / (end - start));
  const pulse = (p, center, width) => Math.max(0, 1 - Math.abs(p - center) / width);

  const SCENES = [
    { id: "intro", index: 0, start: 0.00, end: 0.10, label: "Тишина", hint: "Прокрутите, чтобы навести фокус" },
    { id: "focus", index: 1, start: 0.10, end: 0.30, label: "Фокус", hint: "Прокручивайте медленнее" },
    { id: "camera", index: 2, start: 0.30, end: 0.44, label: "Затвор", hint: "Спуск затвора" },
    { id: "import", index: 3, start: 0.44, end: 0.56, label: "Импорт", hint: "Импорт в Lightroom" },
    { id: "crop", index: 4, start: 0.56, end: 0.68, label: "Кроп", hint: "Кадрирование" },
    { id: "develop", index: 5, start: 0.68, end: 0.90, label: "Проявка", hint: "Проявка" },
    { id: "final", index: 6, start: 0.90, end: 1.00, label: "Взгляд", hint: "Взгляд" },
  ];

  const SLIDERS = [
    { id: "exposure", min: -5, max: 5, from: 0, to: -0.19, start: 0.00, end: 0.14, format: signed(2) },
    { id: "contrast", min: -100, max: 100, from: 0, to: 50, start: 0.10, end: 0.24, format: signed(0) },
    { id: "highlights", min: -100, max: 100, from: 0, to: -65, start: 0.22, end: 0.38, format: signed(0) },
    { id: "shadows", min: -100, max: 100, from: 0, to: 72, start: 0.26, end: 0.42, format: signed(0) },
    { id: "whites", min: -100, max: 100, from: 0, to: 45, start: 0.38, end: 0.52, format: signed(0) },
    { id: "blacks", min: -100, max: 100, from: 0, to: -45, start: 0.42, end: 0.56, format: signed(0) },
    { id: "bw-red", min: -100, max: 100, from: 0, to: 38, start: 0.55, end: 0.64, format: signed(0) },
    { id: "bw-orange", min: -100, max: 100, from: 0, to: 12, start: 0.58, end: 0.67, format: signed(0) },
    { id: "bw-yellow", min: -100, max: 100, from: 0, to: 4, start: 0.61, end: 0.70, format: signed(0) },
    { id: "bw-green", min: -100, max: 100, from: 0, to: 86, start: 0.64, end: 0.73, format: signed(0) },
    { id: "clarity", min: -100, max: 100, from: 0, to: 40, start: 0.72, end: 0.86, format: signed(0) },
    { id: "grain", min: 0, max: 100, from: 0, to: 15, start: 0.78, end: 0.90, format: (v) => String(Math.round(v)) },
  ];

  function signed(digits) {
    return (value) => {
      const abs = digits > 0 ? Math.abs(value).toFixed(digits) : String(Math.round(Math.abs(value)));
      if (Math.round(Math.abs(value) * 10 ** digits) === 0) return digits > 0 ? (0).toFixed(digits) : "0";
      return `${value > 0 ? "+" : "−"}${abs}`;
    };
  }

  const story = document.querySelector("[data-story]");
  const stage = document.querySelector("[data-stage]");
  if (!story || !stage) return;

  const sceneEls = Array.from(stage.querySelectorAll(".scene[data-scene-name]"));
  const railItems = Array.from(stage.querySelectorAll("[data-rail-item]"));
  const hintEl = stage.querySelector("[data-hint]");
  const counterEl = stage.querySelector("[data-counter]");
  const flashEl = stage.querySelector("[data-flash]");
  const focusValueEl = stage.querySelector("[data-focus-value]");

  const importProgressEls = Array.from(stage.querySelectorAll("[data-import-progress]"));
  const importStatusEls = Array.from(stage.querySelectorAll("[data-import-status]"));
  const importPercentEls = Array.from(stage.querySelectorAll("[data-import-percent]"));
  const importButtonEl = stage.querySelector("[data-import-button]");
  const selectedThumbEl = stage.querySelector(".lr-thumb.is-selected");

  const sliderEls = new Map();
  SLIDERS.forEach((slider) => {
    const el = stage.querySelector(`[data-slider="${slider.id}"]`);
    if (!el) return;
    sliderEls.set(slider.id, {
      root: el,
      output: el.querySelector("[data-value]"),
      lastValue: null,
      lastPos: null,
      moving: null,
    });
  });

  const reduceQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  let reduceMotion = reduceQuery.matches;

  let storyTop = 0;
  let storyMax = 1;
  let current = 0;
  let target = 0;
  let raf = 0;
  let frozenProgress = null;
  let activeScene = "";
  let activeIndex = -1;
  let lastHint = "";
  let lastFocusLabel = "";
  let lastImportPct = -1;
  let lastImportStatus = "";
  let lastImportButton = "";
  let lastFlashOpacity = -1;

  function measure() {
    const rect = story.getBoundingClientRect();
    storyTop = rect.top + window.scrollY;
    // Use the stage height (svh), not innerHeight: progress stays stable
    // when the mobile browser chrome shows/hides.
    storyMax = Math.max(1, story.offsetHeight - stage.offsetHeight);
  }

  function targetProgress() {
    return clamp((window.scrollY - storyTop) / storyMax, 0, 1);
  }

  function sceneAt(p) {
    const found = SCENES.find((scene) => p >= scene.start && p < scene.end);
    return found || SCENES[SCENES.length - 1];
  }

  function setScene(scene) {
    if (scene.id !== activeScene) {
      activeScene = scene.id;
      stage.dataset.scene = scene.id;

      sceneEls.forEach((el) => {
        el.classList.toggle("is-active", el.dataset.sceneName === scene.id);
      });

      railItems.forEach((el) => {
        const isActive = el.dataset.railItem === scene.id;
        el.classList.toggle("is-active", isActive);
        if (isActive) el.setAttribute("aria-current", "step");
        else el.removeAttribute("aria-current");
      });
    }

    if (scene.index !== activeIndex) {
      activeIndex = scene.index;
      if (counterEl) counterEl.textContent = String(scene.index).padStart(2, "0");
    }
  }

  function setHint(text) {
    if (!hintEl || text === lastHint) return;
    lastHint = text;
    hintEl.textContent = text;
  }

  function focusLabel(focus) {
    if (focus > 0.84) return "∞";
    if (focus > 0.62) return "5 m";
    if (focus > 0.40) return "2.5 m";
    if (focus > 0.20) return "1.2 m";
    return "0.8 m";
  }

  function renderFocus(focus) {
    if (!focusValueEl) return;
    const label = focusLabel(focus);
    if (label !== lastFocusLabel) {
      lastFocusLabel = label;
      focusValueEl.textContent = label;
    }
  }

  function renderImport(progress) {
    const pct = Math.round(progress * 100);

    importProgressEls.forEach((el) => {
      el.style.width = `${(progress * 100).toFixed(2)}%`;
    });

    if (pct !== lastImportPct) {
      lastImportPct = pct;
      importPercentEls.forEach((el) => {
        el.textContent = `${pct}%`;
      });

      const status = pct <= 1 ? "Ожидание" : pct < 100 ? "Импорт 1 из 1…" : "Готово";
      if (status !== lastImportStatus) {
        lastImportStatus = status;
        importStatusEls.forEach((el) => {
          el.textContent = status;
        });
      }

      if (importButtonEl) {
        const buttonLabel = progress > 0.92 ? "Готово" : "Импортировать";
        if (buttonLabel !== lastImportButton) {
          lastImportButton = buttonLabel;
          importButtonEl.textContent = buttonLabel;
        }
      }
    }

    if (selectedThumbEl) {
      selectedThumbEl.classList.toggle("is-imported", progress > 0.92);
    }
  }

  function renderDevelop(progress) {
    const grade = smoothstep(local(progress, 0.02, 0.82));
    const wipe = smoothstep(local(progress, 0.86, 1)) * 0.5;

    stage.style.setProperty("--grade", grade.toFixed(4));
    stage.style.setProperty("--wipe", wipe.toFixed(4));

    SLIDERS.forEach((slider) => {
      const cached = sliderEls.get(slider.id);
      if (!cached) return;

      const raw = local(progress, slider.start, slider.end);
      const eased = easeOutCubic(raw);
      const value = slider.from + (slider.to - slider.from) * eased;
      const pos = (value - slider.min) / (slider.max - slider.min);

      if (cached.lastValue === null || Math.abs(value - cached.lastValue) > 0.0001) {
        cached.lastValue = value;
        cached.output.textContent = slider.format(value);
      }

      if (cached.lastPos === null || Math.abs(pos - cached.lastPos) > 0.0001) {
        cached.lastPos = pos;
        cached.root.style.setProperty("--v", pos.toFixed(5));
      }

      const moving = raw > 0 && raw < 1;
      if (moving !== cached.moving) {
        cached.moving = moving;
        cached.root.classList.toggle("is-moving", moving);
      }
    });
  }

  function render(p) {
    const focus = smoothstep(local(p, 0.10, 0.30));
    const camera = smoothstep(local(p, 0.30, 0.44));
    const importProgress = local(p, 0.44, 0.56);
    const crop = smoothstep(local(p, 0.56, 0.68));
    const develop = local(p, 0.68, 0.90);
    const final = smoothstep(local(p, 0.90, 1));

    stage.style.setProperty("--p", p.toFixed(5));
    stage.style.setProperty("--focus", focus.toFixed(5));
    stage.style.setProperty("--camera", camera.toFixed(5));
    stage.style.setProperty("--import", importProgress.toFixed(5));
    stage.style.setProperty("--develop", develop.toFixed(5));
    stage.style.setProperty("--crop", crop.toFixed(5));
    stage.style.setProperty("--final", final.toFixed(5));

    const scene = sceneAt(p);
    setScene(scene);

    if (scene.id === "focus") {
      setHint(focus < 0.84 ? "Прокручивайте медленнее" : "Фокус пойман");
    } else {
      setHint(scene.hint);
    }

    renderFocus(focus);
    renderImport(importProgress);
    renderDevelop(develop);

    const flash = Math.max(
      pulse(p, 0.305, 0.014),
      pulse(p, 0.445, 0.012),
      pulse(p, 0.685, 0.012),
    );

    if (flashEl) {
      if (Math.abs(flash - lastFlashOpacity) > 0.001) {
        lastFlashOpacity = flash;
        flashEl.style.opacity = (flash * 0.94).toFixed(3);
      }
      if (flash > 0) {
        flashEl.style.background = p > 0.43 && p < 0.58 ? "#dfeaff" : "#f4f0e8";
      }
    }
  }

  function tick() {
    if (frozenProgress !== null) {
      render(frozenProgress);
      raf = 0;
      return;
    }

    target = targetProgress();

    if (reduceMotion) {
      current = target;
      render(current);
      raf = 0;
      return;
    }

    current += (target - current) * 0.12;

    if (Math.abs(target - current) < 0.00015) {
      current = target;
      raf = 0;
    } else {
      raf = requestAnimationFrame(tick);
    }

    render(current);
  }

  function kick() {
    if (frozenProgress !== null) {
      render(frozenProgress);
      return;
    }
    if (raf) return;
    raf = requestAnimationFrame(tick);
  }

  function syncNow() {
    if (frozenProgress !== null) {
      render(frozenProgress);
      return;
    }
    measure();
    target = targetProgress();
    current = target;
    if (raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
    render(current);
  }

  function initCameraScreen() {
    const canvas = document.querySelector("[data-camera-screen]");
    const screen = canvas && canvas.closest(".camera-photo__screen");
    if (!canvas || !screen) return;

    const gl = canvas.getContext("webgl", {
      alpha: true,
      premultipliedAlpha: false,
      antialias: true,
    });
    if (!gl) return;

    const vertexShaderSource = `
      attribute vec2 a_pos;
      attribute vec2 a_tex;
      varying vec2 v_tex;
      void main() {
        gl_Position = vec4(a_pos, 0.0, 1.0);
        v_tex = a_tex;
      }
    `;

    const fragmentShaderSource = `
      precision mediump float;
      uniform sampler2D u_tex;
      varying vec2 v_tex;
      void main() {
        gl_FragColor = texture2D(u_tex, v_tex);
      }
    `;

    const compile = (type, source) => {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        gl.deleteShader(shader);
        return null;
      }
      return shader;
    };

    const vs = compile(gl.VERTEX_SHADER, vertexShaderSource);
    const fs = compile(gl.FRAGMENT_SHADER, fragmentShaderSource);
    if (!vs || !fs) return;

    const program = gl.createProgram();
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
    gl.useProgram(program);

    // The LCD active area inside camera-80d-rear.jpg, expressed as a
    // quadrilateral. WebGL interpolates the texture with perspective,
    // so the photo sits on the angled screen instead of looking pasted flat.
    const boxW = 690;
    const boxH = 580;
    const quad = [
      [0, 58],    // top-left
      [690, 0],   // top-right — поднят
      [0, 570],   // bottom-left — поднят
      [680, 545], // bottom-right
    ];
    const positions = new Float32Array(quad.flatMap(([x, y]) => [
      (x / boxW) * 2 - 1,
      1 - (y / boxH) * 2,
    ]));

    const texCoords = new Float32Array([
      0, 1,
      1, 1,
      0, 0,
      1, 0,
    ]);

    const posBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, posBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, positions, gl.STATIC_DRAW);
    const aPos = gl.getAttribLocation(program, "a_pos");
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

    const texBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, texBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, texCoords, gl.STATIC_DRAW);
    const aTex = gl.getAttribLocation(program, "a_tex");
    gl.enableVertexAttribArray(aTex);
    gl.vertexAttribPointer(aTex, 2, gl.FLOAT, false, 0, 0);

    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);

    let ready = false;
    let resizeObserver = null;

    function draw() {
      if (!ready) return;
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    function resize() {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const width = Math.max(1, Math.round(rect.width * dpr));
      const height = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      draw();
    }

    const image = new Image();
    image.decoding = "async";
    image.onload = () => {
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
      ready = true;
      screen.classList.add("is-webgl");
      if ("ResizeObserver" in window) {
        resizeObserver = new ResizeObserver(resize);
        resizeObserver.observe(canvas);
      }
      resize();
    };
    image.src = "assets/photo-color-7x6.jpg";
  }

  initCameraScreen();

  railItems.forEach((item) => {
    item.addEventListener("click", () => {
      const id = item.dataset.goto;
      const scene = SCENES.find((s) => s.id === id);
      if (!scene) return;

      measure();
      const destination = scene.id === "final" ? 0.965 : scene.start + 0.006;
      window.scrollTo({
        top: storyTop + destination * storyMax,
        behavior: reduceMotion ? "auto" : "smooth",
      });
    });
  });

  document.querySelectorAll('a[href="#story-text"]').forEach((link) => {
    link.addEventListener("click", () => {
      const details = document.querySelector("#story-text");
      if (details && "open" in details) details.open = true;
    });
  });

  if (window.location.hash === "#story-text") {
    const details = document.querySelector("#story-text");
    if (details && "open" in details) details.open = true;
  }

  window.addEventListener("scroll", kick, { passive: true });
  window.addEventListener("resize", syncNow, { passive: true });
  window.addEventListener("orientationchange", () => {
    window.setTimeout(syncNow, 120);
  });
  window.addEventListener("pageshow", syncNow);

  if (reduceQuery.addEventListener) {
    reduceQuery.addEventListener("change", (event) => {
      reduceMotion = event.matches;
      syncNow();
    });
  }

  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(syncNow).catch(() => {});
  }

  window.addEventListener("load", syncNow, { once: true });

  // Initial state: show the intro immediately, then sync to the current scroll.
  measure();
  target = targetProgress();
  current = target;
  render(current);

  // Small debug hook for the prototype (also handy when reviewing scenes):
  // __lumen.scrollTo(0.62) jumps to a normalized progress point.
  window.__lumen = {
    measure,
    syncNow,
    render,
    get progress() {
      return current;
    },
    scrollTo(progress) {
      frozenProgress = null;
      document.documentElement.classList.remove("freeze");
      measure();
      const p = clamp(progress);
      window.scrollTo(0, storyTop + p * storyMax);
      current = p;
      target = p;
      render(p);
    },
  };

  const freezeParam = new URLSearchParams(window.location.search).get("freeze");
  if (freezeParam !== null && Number.isFinite(Number(freezeParam))) {
    frozenProgress = clamp(Number(freezeParam));
    reduceMotion = true;
    document.documentElement.classList.add("freeze");
    render(frozenProgress);
  }

  let debugProgress = new URLSearchParams(window.location.search).get("p");
  if (debugProgress === null && window.location.hash.startsWith("#p=")) {
    debugProgress = window.location.hash.slice(3);
  }
  if (debugProgress !== null && Number.isFinite(Number(debugProgress))) {
    window.requestAnimationFrame(() => {
      window.__lumen.scrollTo(Number(debugProgress));
    });
  }
})();
