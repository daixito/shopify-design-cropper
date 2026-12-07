/* SpookPads - recortador de diseño. Cropper propio en canvas (sin librerías externas).
   API: SpDesignCropper.open({ img, widthCm, heightCm, view, maxBytes, onConfirm, onCancel })
        SpDesignCropper.render({ img, view, widthCm, heightCm, maxBytes }, callback)  */
(function () {
  'use strict';
  if (window.SpDesignCropper) return;

  var MAX_ZOOM = 6;
  var DPI_GOOD = 150;
  var DPI_LOW = 100;
  var DPI_TARGET_MAX = 300;
  var MAX_PIXELS = 16000000; /* limite seguro de canvas en moviles */
  var RADIUS_RATIO = 0.03;

  var modal = null;
  var ui = {};
  var cur = null; /* sesion actual */
  var lastFocus = null;

  function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }

  function build() {
    modal = document.createElement('div');
    modal.className = 'sp-crop';
    modal.hidden = true;
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'sp-crop-title');
    modal.innerHTML =
      '<div class="sp-crop__panel">' +
        '<div class="sp-crop__head">' +
          '<h2 class="sp-crop__title" id="sp-crop-title">Recorta tu diseño</h2>' +
          '<p class="sp-crop__sub" data-sp-crop-sub></p>' +
        '</div>' +
        '<div class="sp-crop__stage" data-sp-crop-stage>' +
          '<canvas class="sp-crop__canvas" data-sp-crop-canvas tabindex="0" aria-label="Zona de recorte. Arrastra para mover la imagen, usa las flechas para ajustar y más o menos para el zoom."></canvas>' +
        '</div>' +
        '<p class="sp-crop__hint">La zona iluminada es lo que se imprimirá. Lo que queda fuera se descarta.</p>' +
        '<div class="sp-crop__controls">' +
          '<button type="button" class="sp-crop__icon-btn" data-sp-crop-zoomout aria-label="Alejar">−</button>' +
          '<input type="range" class="sp-crop__range" min="100" max="' + (MAX_ZOOM * 100) + '" step="1" value="100" data-sp-crop-range aria-label="Zoom">' +
          '<button type="button" class="sp-crop__icon-btn" data-sp-crop-zoomin aria-label="Acercar">+</button>' +
          '<button type="button" class="sp-crop__reset" data-sp-crop-reset>Restablecer</button>' +
        '</div>' +
        '<div class="sp-crop__quality" data-sp-crop-quality data-level="ok" aria-live="polite">' +
          '<span class="sp-crop__quality-dot" aria-hidden="true"></span>' +
          '<span class="sp-crop__quality-text" data-sp-crop-quality-text></span>' +
        '</div>' +
        '<p class="sp-crop__warn" data-sp-crop-warn hidden></p>' +
        '<div class="sp-crop__actions">' +
          '<button type="button" class="sp-crop__btn sp-crop__btn--ghost" data-sp-crop-cancel>Cancelar</button>' +
          '<button type="button" class="sp-crop__btn sp-crop__btn--primary" data-sp-crop-ok>Usar este recorte</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(modal);
    ui.sub = modal.querySelector('[data-sp-crop-sub]');
    ui.stage = modal.querySelector('[data-sp-crop-stage]');
    ui.canvas = modal.querySelector('[data-sp-crop-canvas]');
    ui.ctx = ui.canvas.getContext('2d');
    ui.range = modal.querySelector('[data-sp-crop-range]');
    ui.quality = modal.querySelector('[data-sp-crop-quality]');
    ui.qualityText = modal.querySelector('[data-sp-crop-quality-text]');
    ui.warn = modal.querySelector('[data-sp-crop-warn]');
    ui.ok = modal.querySelector('[data-sp-crop-ok]');
    ui.cancel = modal.querySelector('[data-sp-crop-cancel]');

    ui.cancel.addEventListener('click', function () { close(true); });
    ui.ok.addEventListener('click', confirm);
    modal.querySelector('[data-sp-crop-reset]').addEventListener('click', function () {
      if (!cur) return;
      cur.z = 1; cur.cx = cur.img.naturalWidth / 2; cur.cy = cur.img.naturalHeight / 2; update();
    });
    modal.querySelector('[data-sp-crop-zoomin]').addEventListener('click', function () { zoomBy(1.15); });
    modal.querySelector('[data-sp-crop-zoomout]').addEventListener('click', function () { zoomBy(1 / 1.15); });
    ui.range.addEventListener('input', function () {
      if (!cur) return;
      cur.z = clamp(parseInt(ui.range.value, 10) / 100, 1, MAX_ZOOM); update();
    });
    modal.addEventListener('mousedown', function (e) { if (e.target === modal) close(true); });
    modal.addEventListener('keydown', onKey);

    /* arrastrar / pellizcar */
    var pointers = {};
    var lastPinch = 0;
    ui.canvas.addEventListener('pointerdown', function (e) {
      if (!cur) return;
      pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
      try { ui.canvas.setPointerCapture(e.pointerId); } catch (err) {}
      lastPinch = 0;
      ui.canvas.classList.add('is-grabbing');
    });
    ui.canvas.addEventListener('pointermove', function (e) {
      if (!cur || !pointers[e.pointerId]) return;
      var prev = pointers[e.pointerId];
      var ids = Object.keys(pointers);
      if (ids.length >= 2) {
        pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
        var a = pointers[ids[0]], b = pointers[ids[1]];
        var d = Math.hypot(a.x - b.x, a.y - b.y);
        if (lastPinch) zoomBy(d / lastPinch);
        lastPinch = d;
      } else {
        var dx = e.clientX - prev.x, dy = e.clientY - prev.y;
        pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
        cur.cx -= dx / cur.s; cur.cy -= dy / cur.s; update();
      }
    });
    function up(e) {
      delete pointers[e.pointerId];
      lastPinch = 0;
      if (!Object.keys(pointers).length) ui.canvas.classList.remove('is-grabbing');
    }
    ui.canvas.addEventListener('pointerup', up);
    ui.canvas.addEventListener('pointercancel', up);
    ui.canvas.addEventListener('wheel', function (e) {
      if (!cur) return;
      e.preventDefault();
      zoomBy(Math.exp(-e.deltaY * 0.0015));
    }, { passive: false });
    window.addEventListener('resize', function () { if (cur) { layout(); update(); } });
  }

  function onKey(e) {
    if (!cur) return;
    if (e.key === 'Escape') { e.preventDefault(); close(true); return; }
    if (e.key === 'Tab') {
      var f = modal.querySelectorAll('button, input, canvas[tabindex]');
      if (!f.length) return;
      var first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      return;
    }
    if (document.activeElement !== ui.canvas) return;
    var step = 20 / cur.s;
    if (e.key === 'ArrowLeft') { cur.cx -= step; }
    else if (e.key === 'ArrowRight') { cur.cx += step; }
    else if (e.key === 'ArrowUp') { cur.cy -= step; }
    else if (e.key === 'ArrowDown') { cur.cy += step; }
    else if (e.key === '+' || e.key === '=') { zoomBy(1.1); return; }
    else if (e.key === '-') { zoomBy(1 / 1.1); return; }
    else return;
    e.preventDefault(); update();
  }

  function zoomBy(f) {
    if (!cur) return;
    cur.z = clamp(cur.z * f, 1, MAX_ZOOM);
    update();
  }

  /* Calcula marco y escala base segun el tamaño del escenario */
  function layout() {
    var W = ui.stage.clientWidth || 600;
    var H = ui.stage.clientHeight || 360;
    var dpr = window.devicePixelRatio || 1;
    ui.canvas.width = Math.round(W * dpr);
    ui.canvas.height = Math.round(H * dpr);
    ui.canvas.style.width = W + 'px';
    ui.canvas.style.height = H + 'px';
    var pad = Math.max(14, Math.min(28, W * 0.04));
    var aw = W - pad * 2, ah = H - pad * 2;
    var ratio = cur.widthCm / cur.heightCm;
    var fw = aw, fh = aw / ratio;
    if (fh > ah) { fh = ah; fw = ah * ratio; }
    cur.W = W; cur.H = H; cur.dpr = dpr;
    cur.fw = fw; cur.fh = fh; cur.fx = (W - fw) / 2; cur.fy = (H - fh) / 2;
    cur.minS = Math.max(fw / cur.img.naturalWidth, fh / cur.img.naturalHeight);
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function constrain() {
    var iw = cur.img.naturalWidth, ih = cur.img.naturalHeight;
    cur.z = clamp(cur.z, 1, MAX_ZOOM);
    cur.s = cur.minS * cur.z;
    var halfW = cur.fw / (2 * cur.s), halfH = cur.fh / (2 * cur.s);
    cur.cx = halfW * 2 >= iw ? iw / 2 : clamp(cur.cx, halfW, iw - halfW);
    cur.cy = halfH * 2 >= ih ? ih / 2 : clamp(cur.cy, halfH, ih - halfH);
  }

  function update() {
    constrain();
    draw();
    ui.range.value = String(Math.round(cur.z * 100));
    var dpi = currentDpi();
    var level = dpi >= DPI_GOOD ? 'ok' : (dpi >= DPI_LOW ? 'warn' : 'bad');
    ui.quality.setAttribute('data-level', level);
    var label = level === 'ok' ? 'Buena calidad' : (level === 'warn' ? 'Calidad justa' : 'Calidad baja');
    ui.qualityText.textContent = 'Calidad de impresión: ' + Math.round(dpi) + ' DPI · ' + label;
    if (level === 'ok') {
      ui.warn.hidden = true;
    } else {
      var needW = Math.round(cur.widthCm / 2.54 * DPI_GOOD), needH = Math.round(cur.heightCm / 2.54 * DPI_GOOD);
      ui.warn.hidden = false;
      ui.warn.textContent = (level === 'bad'
        ? 'Tu imagen es pequeña para este tamaño y se verá pixelada al imprimir. '
        : 'Tu imagen está justa para este tamaño y puede verse algo suave al imprimir. ') +
        'Para una impresión nítida usa una imagen de al menos ' + needW + ' × ' + needH + ' px' +
        (cur.z > 1 ? ' o reduce el zoom.' : '.');
    }
  }

  function currentDpi() {
    var srcW = cur.fw / cur.s;
    return srcW / (cur.widthCm / 2.54);
  }

  function draw() {
    var ctx = ui.ctx, c = cur;
    ctx.setTransform(c.dpr, 0, 0, c.dpr, 0, 0);
    ctx.clearRect(0, 0, c.W, c.H);
    ctx.fillStyle = '#0a0a0c';
    ctx.fillRect(0, 0, c.W, c.H);
    ctx.imageSmoothingQuality = 'high';
    var ix = c.fx + c.fw / 2 - c.cx * c.s, iy = c.fy + c.fh / 2 - c.cy * c.s;
    var iw = c.img.naturalWidth * c.s, ih = c.img.naturalHeight * c.s;
    var r = Math.min(c.fw, c.fh) * RADIUS_RATIO;
    ctx.globalAlpha = 0.3;
    ctx.drawImage(c.img, ix, iy, iw, ih);
    ctx.globalAlpha = 1;
    ctx.save();
    roundRect(ctx, c.fx, c.fy, c.fw, c.fh, r);
    ctx.clip();
    ctx.drawImage(c.img, ix, iy, iw, ih);
    /* guias de tercios muy suaves */
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (var i = 1; i < 3; i++) {
      ctx.moveTo(c.fx + c.fw * i / 3, c.fy); ctx.lineTo(c.fx + c.fw * i / 3, c.fy + c.fh);
      ctx.moveTo(c.fx, c.fy + c.fh * i / 3); ctx.lineTo(c.fx + c.fw, c.fy + c.fh * i / 3);
    }
    ctx.stroke();
    ctx.restore();
    roundRect(ctx, c.fx, c.fy, c.fw, c.fh, r);
    ctx.strokeStyle = '#e3fc02';
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  function lockScroll(on) {
    document.documentElement.classList.toggle('sp-crop-open', !!on);
  }

  function open(opts) {
    if (!modal) build();
    var img = opts.img;
    cur = {
      img: img, widthCm: opts.widthCm, heightCm: opts.heightCm, maxBytes: opts.maxBytes,
      onConfirm: opts.onConfirm, onCancel: opts.onCancel,
      z: opts.view && opts.view.z ? opts.view.z : 1,
      cx: opts.view && typeof opts.view.cx === 'number' ? opts.view.cx : img.naturalWidth / 2,
      cy: opts.view && typeof opts.view.cy === 'number' ? opts.view.cy : img.naturalHeight / 2
    };
    ui.sub.textContent = 'Alfombrilla de ' + opts.widthCm + ' × ' + opts.heightCm + ' cm. Arrastra la imagen para moverla y usa el zoom para encuadrar.';
    lastFocus = document.activeElement;
    modal.hidden = false;
    lockScroll(true);
    layout();
    update();
    ui.ok.focus();
  }

  function close(cancelled) {
    var session = cur;
    modal.hidden = true;
    lockScroll(false);
    cur = null;
    if (lastFocus && lastFocus.focus) { try { lastFocus.focus(); } catch (e) {} }
    if (cancelled && session && session.onCancel) session.onCancel();
  }

  function confirm() {
    if (!cur) return;
    var session = cur;
    ui.ok.disabled = true;
    ui.ok.textContent = 'Procesando…';
    render({ img: session.img, view: { z: session.z, cx: session.cx, cy: session.cy }, widthCm: session.widthCm, heightCm: session.heightCm, maxBytes: session.maxBytes }, function (res) {
      ui.ok.disabled = false;
      ui.ok.textContent = 'Usar este recorte';
      if (!res) {
        ui.warn.hidden = false;
        ui.warn.textContent = 'No se ha podido generar el recorte en este dispositivo. Prueba con una imagen más pequeña o desde un ordenador.';
        return;
      }
      cur = null;
      modal.hidden = true;
      lockScroll(false);
      if (lastFocus && lastFocus.focus) { try { lastFocus.focus(); } catch (e) {} }
      if (session.onConfirm) session.onConfirm(res);
    });
  }

  /* Genera el archivo recortado a partir de una vista guardada (independiente del tamaño en pantalla) */
  function render(o, cb) {
    var img = o.img, iw = img.naturalWidth, ih = img.naturalHeight;
    var ratio = o.widthCm / o.heightCm;
    var z = clamp(o.view && o.view.z || 1, 1, MAX_ZOOM);
    var sw = Math.min(iw, ih * ratio) / z;
    var sh = sw / ratio;
    var cx = o.view && typeof o.view.cx === 'number' ? o.view.cx : iw / 2;
    var cy = o.view && typeof o.view.cy === 'number' ? o.view.cy : ih / 2;
    cx = sw >= iw ? iw / 2 : clamp(cx, sw / 2, iw - sw / 2);
    cy = sh >= ih ? ih / 2 : clamp(cy, sh / 2, ih - sh / 2);
    var sx = cx - sw / 2, sy = cy - sh / 2;
    var srcDpi = sw / (o.widthCm / 2.54);

    var ow = Math.min(sw, o.widthCm / 2.54 * DPI_TARGET_MAX);
    var oh = ow / ratio;
    if (ow * oh > MAX_PIXELS) { var k = Math.sqrt(MAX_PIXELS / (ow * oh)); ow *= k; oh *= k; }
    ow = Math.max(1, Math.round(ow)); oh = Math.max(1, Math.round(oh));

    var attempts = 0;
    var qualities = [0.92, 0.86, 0.78, 0.7];
    function tryRender() {
      attempts++;
      var canvas = document.createElement('canvas');
      canvas.width = ow; canvas.height = oh;
      var ctx = canvas.getContext('2d');
      if (!ctx) { cb(null); return; }
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, ow, oh);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, ow, oh);
      var qi = 0;
      (function encode() {
        canvas.toBlob(function (blob) {
          if (!blob) {
            if (attempts > 6) { cb(null); return; }
            ow = Math.round(ow * 0.75); oh = Math.round(oh * 0.75); tryRender(); return;
          }
          if (blob.size > o.maxBytes) {
            qi++;
            if (qi < qualities.length) { encode(); return; }
            if (attempts > 6) { cb(null); return; }
            ow = Math.round(ow * 0.85); oh = Math.round(oh * 0.85); tryRender(); return;
          }
          setDensity(blob, ow, o.widthCm, function (finalBlob) {
            var name = 'recorte-' + o.widthCm + 'x' + o.heightCm + 'cm.jpg';
            var file;
            try { file = new File([finalBlob], name, { type: 'image/jpeg', lastModified: Date.now() }); }
            catch (e) { file = finalBlob; file.name = name; }
            cb({
              file: file, width: ow, height: oh,
              dpi: Math.round(ow / (o.widthCm / 2.54)),
              sourceDpi: Math.round(srcDpi),
              view: { z: z, cx: cx, cy: cy },
              widthCm: o.widthCm, heightCm: o.heightCm
            });
          });
        }, 'image/jpeg', qualities[qi]);
      })();
    }
    tryRender();
  }

  /* Escribe los DPI reales en la cabecera JFIF para que el archivo diga a qué tamaño se imprime */
  function setDensity(blob, pxWidth, widthCm, cb) {
    var dpi = Math.min(65535, Math.max(1, Math.round(pxWidth / (widthCm / 2.54))));
    if (!blob.arrayBuffer) { cb(blob); return; }
    blob.arrayBuffer().then(function (buf) {
      var b = new Uint8Array(buf);
      if (b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF && b[3] === 0xE0 && b[6] === 0x4A && b[7] === 0x46 && b[8] === 0x49 && b[9] === 0x46) {
        b[13] = 1;
        b[14] = (dpi >> 8) & 255; b[15] = dpi & 255;
        b[16] = (dpi >> 8) & 255; b[17] = dpi & 255;
        cb(new Blob([b], { type: 'image/jpeg' }));
      } else cb(blob);
    }, function () { cb(blob); });
  }

  window.SpDesignCropper = { open: open, render: render };
})();
