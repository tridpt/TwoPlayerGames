// Chỉ bản tĩnh có tay cầm nạp file này. SDK chỉ nạp sau khi chọn Kết nối.
GameRegistry.get("pong").createLocalControls = function (t, playAgain) {
  const colors = ["#ff5d73", "#4dd0e1"];
  const side = (i) => i ? t("P2 · Phải", "P2 · Right") : t("P1 · Trái", "P1 · Left");
  const device = (p) => t("Máy ", "Phone ") + p.number;
  let room, players, pending, layout, move, setPaused;
  let failed = false, help = false, paused = false, over = false, round = 0, serial = 0;
  const off = [];

  function add(parent, tag, cls = "") {
    const el = document.createElement(tag);
    el.className = cls;
    parent.appendChild(el);
    return el;
  }
  function button(parent, action) {
    const el = add(parent, "button", "btn");
    el.type = "button";
    el.onclick = action;
    return el;
  }

  const root = document.createElement("div");
  root.className = "pong-local";
  const bar = add(root, "div", "pong-controls");
  bar.setAttribute("aria-live", "polite");
  const left = add(bar, "span");
  const open = button(bar, () => { dialog.showModal(); refresh(); });
  const pause = button(bar, () => { paused = !paused; refresh(); });
  const right = add(bar, "span");
  const dialog = add(root, "dialog", "pong-pair");
  dialog.setAttribute("aria-labelledby", "pong-pair-title");
  const title = add(dialog, "h3");
  title.id = "pong-pair-title";
  const status = add(dialog, "p");
  status.setAttribute("role", "status");
  const qr = add(dialog, "img");
  qr.onerror = () => {
    qr.removeAttribute("src");
    if (room && !room.joinCode) stop(true);
    else refresh();
  };
  const code = add(dialog, "strong");
  const note = add(dialog, "p");
  const actions = add(dialog, "div", "pong-controls");
  const close = button(actions, () => { if (pending) stop(); dialog.close(); });
  const connect = button(actions, start);
  connect.classList.add("primary");
  const disconnect = button(actions, () => { stop(); dialog.close(); });
  dialog.onclose = () => {
    if (pending) stop();
    else refresh();
  };

  function owner(i) {
    return players && [...players.values()].find((p) => p.seat === i);
  }
  function blocked() {
    return help || dialog.open || document.hidden;
  }

  // Một màn hình riêng cho mỗi ID. Không đưa tên, hồ sơ, điểm hay trạng thái bàn vào gói tin.
  function view(p) {
    const { surface, row, column, lcd, keys } = layout;
    const i = p.seat;
    const color = colors[i];
    const name = device(p);
    const panel = (text, sub) => lcd({ title: "Pong · " + name, text, sub });
    const tray = (list, columns = 1) => keys(list, { shape: "tile", columns });
    let content, phase;
    if (i === null) {
      phase = "choose";
      content = column([
        panel(t("Chọn vợt", "Choose a paddle"), t("Xem màu trên máy tính", "Match the color on the computer")),
        tray(colors.map((c, seat) => ({
          id: "p" + (seat + 1), label: side(seat), color: c, disabled: !!owner(seat), event: "seat", payload: { seat },
        })), 2),
      ]);
    } else if (blocked()) {
      phase = "wait";
      content = panel(side(i), t("Tiếp tục trên máy tính", "Continue on the computer"));
    } else if (over || paused) {
      phase = over ? "again" : "resume";
      content = column([
        panel(side(i), over ? t("Hết ván", "Round over") : t("Tạm dừng", "Paused")),
        tray([{ id: phase, color, label: over ? t("Chơi tiếp", "Play again") : t("Tiếp tục", "Resume"),
          event: phase, payload: { round } }]),
      ]);
    } else {
      phase = "play";
      content = row([
        keys([{ id: "up", label: t("Lên", "Up"), icon: "up", color, button: 12 }]),
        column([
          panel(side(i), t("Giữ để di chuyển", "Hold to move")),
          keys([{ id: "pause", label: t("Tạm dừng", "Pause"), event: "pause", payload: { round } }],
            { shape: "tile", size: 110 }),
        ]),
        keys([{ id: "down", label: t("Xuống", "Down"), icon: "down", color, button: 13 }]),
      ]);
    }
    const id = "pong-" + round + "-" + p.revision + "-" + phase;
    return { ...surface({ id, root: content }), playerLabel: i === null ? "Pong" : "P" + (i + 1),
      ...(color ? { playerColor: color } : {}) };
  }

  function refresh() {
    setPaused(paused || blocked());
    [left, right].forEach((label, i) => {
      const p = owner(i);
      let text = i ? "↑/↓" : "W/S";
      if (p) text = device(p) + (p.connected ? "" : t(" (mất kết nối)", " (offline)"));
      label.textContent = side(i) + " · " + text;
      label.style.borderColor = colors[i];
      if (!p?.connected) move(i, 0);
    });
    open.textContent = failed ? t("Thử kết nối lại", "Retry phone") : t("Điện thoại", "Phone controls");
    pause.textContent = paused ? t("Tiếp tục", "Resume") : t("Tạm dừng", "Pause");
    pause.disabled = over;
    title.textContent = t("Pong · Điều khiển bằng điện thoại", "Pong · Phone controls");
    const invite = dialog.open && room && players.online && players.size < 2;
    qr.hidden = !invite || !qr.hasAttribute("src");
    code.hidden = !invite || !room.joinCode;
    qr.alt = t("Quét mã QR để kết nối", "Scan QR to connect");
    code.textContent = code.hidden ? "" : room.joinCode;
    connect.hidden = !!room || !!pending;
    disconnect.hidden = !room;
    disconnect.textContent = t("Ngắt tất cả", "Disconnect all");
    connect.textContent = failed ? t("Thử lại", "Retry") : t("Kết nối", "Connect");
    close.textContent = room ? t("Về sân", "Back to game") : t("Hủy", "Cancel");
    if (invite) {
      status.textContent = qr.hidden ? t("Nhập mã tại controller.plus.", "Enter the code at controller.plus.")
        : code.hidden ? t("Quét mã QR bằng camera điện thoại.", "Scan the QR with your phone camera.")
        : t("Quét mã QR hoặc nhập mã tại controller.plus.", "Scan the QR or enter the code at controller.plus.");
      note.textContent = t("Chọn “Join in your browser”, nhấn Play hoặc Skip rồi chọn P1 hoặc P2. Giữ nút để bắt đầu.",
        "Choose “Join in your browser”, tap Play or Skip, then choose P1 or P2. Hold a direction to start.");
    } else if (room) {
      status.textContent = players.online ? t("Đã có hai điện thoại.", "Two phones paired.") : t("Đang kết nối lại…", "Reconnecting…");
      note.textContent = t("Máy mất kết nối được giữ chỗ 5 phút. Để rời chỗ, chọn Disconnect trên điện thoại.",
        "Disconnected seats are held for 5 minutes. Use Disconnect on your phone to leave.");
    } else {
      status.textContent = pending ? t("Đang kết nối…", "Connecting…")
        : failed ? t("Không kết nối được. Bạn vẫn có thể dùng bàn phím.", "Connection failed. The keyboard still works.")
        : t("Dùng một hoặc hai điện thoại. Không cần cài ứng dụng.", "Use one or two phones. No app needed.");
      note.textContent = t("Kết nối qua controller.plus để ghép máy và chuyển nút bấm. Trang điện thoại có thống kê sử dụng theo mã ngẫu nhiên. Có thể bỏ qua tên.",
        "Connect uses controller.plus for pairing and button input. Its phone page counts usage with a random ID. You can skip the name.");
    }
    if (!players?.online) return;
    for (const p of players.values()) {
      if (!p.connected) continue;
      room.view(p.id, view(p));
    }
  }

  function event({ playerId, event, payload }) {
    const p = players.get(playerId);
    if (!players.online || !p?.connected) return;
    if (event === "controller-leave") return room.remove(playerId);
    if (event === "seat" && p.seat === null) {
      const seat = payload?.seat;
      if ((seat !== 0 && seat !== 1) || owner(seat)) return;
      p.seat = seat;
      dialog.close();
      refresh();
      return;
    }
    if (p.seat === null || blocked() || payload?.round !== round) return;
    if (over) {
      if (event === "again") playAgain();
    } else if (event === (paused ? "resume" : "pause")) {
      paused = !paused;
      refresh();
    }
  }

  function input({ playerId, input }) {
    const p = players.get(playerId);
    if (!players.online || !p?.connected || p.seat === null) return;
    const dir = Number(input.buttons[13] > 0.5) - Number(input.buttons[12] > 0.5);
    // Không tự giao bóng lại vì gói giữ nút lặp sau khi ghi điểm.
    if (p.dir === dir) return;
    p.dir = dir;
    if (!blocked() && !paused && !over) move(p.seat, dir);
  }

  function stop(error = false) {
    pending?.abort();
    pending = null;
    off.splice(0).forEach((fn) => fn());
    players?.close();
    players = null;
    room?.close();
    room = null;
    qr.removeAttribute("src");
    failed = error;
    refresh();
  }

  async function start() {
    if (pending || room) return;
    if (!navigator.onLine) return stop(true);
    const request = new AbortController();
    pending = request;
    failed = false;
    refresh();
    try {
      const [{ createRoom, trackPlayers }, surface] = await Promise.all([
        import("../sdk/src/relay-host.mjs"), import("../sdk/src/surface.mjs"),
      ]);
      if (request.signal.aborted) return;
      layout = surface;
      const next = await createRoom({
        game: { id: "pong", name: "Pong" }, maxPlayers: 2, localControllers: false, peer: false,
        relay: "https://controller.plus",
        signal: request.signal,
        fetchImpl: (url, init) => fetch(url, { ...init, credentials: "omit", referrerPolicy: "no-referrer",
          redirect: "error", signal: AbortSignal.any([request.signal, init.signal]) }),
      });
      if (request.signal.aborted) return next.close();
      room = next;
      serial = 0;
      if (!room.qrSVG && !room.joinCode) return stop(true);
      if (room.qrSVG) qr.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(room.qrSVG);
      trackPlayers(room, {
        create: () => ({ seat: null, number: ++serial, dir: 0, revision: 0 }),
        changed(all) { players = all; refresh(); },
      });
      off.push(room.on("input", input), room.on("event", event),
        room.on("reconnect", ({ playerId }) => {
          // SDK bỏ qua màn hình trùng nhau. Cấp ID mới cho lần kết nối mới, giữ nguyên vợt.
          const p = players.get(playerId);
          if (!p) return;
          p.revision++;
          p.dir = 0;
          if (p.connected) room.view(p.id, view(p));
        }),
        room.on("error", ({ code }) => { if (code === "room_expired" || code === "unauthorized") stop(true); }),
        room.session.on("disconnected", () => { if (!room.session.reconnect) stop(true); }));
      pending = null;
      refresh();
    } catch {
      if (!request.signal.aborted) stop(true);
    }
  }

  function hide() {
    stop();
    dialog.close();
  }
  window.addEventListener("pagehide", hide);
  document.addEventListener("visibilitychange", refresh);
  return {
    hint: () => t("Sau khi đóng hướng dẫn, chọn Điện thoại để ghép máy cho P1 hoặc P2.",
      "Close this guide and choose Phone controls to pair P1 or P2."),
    attach(canvas, onMove, onPause) {
      move = onMove;
      setPaused = onPause;
      round++;
      over = paused = help = false;
      canvas.replaceWith(root);
      root.replaceChildren(bar, dialog, canvas);
      refresh();
    },
    help(value) { help = value; refresh(); },
    finish() { over = true; refresh(); },
    refresh,
    destroy() {
      window.removeEventListener("pagehide", hide);
      document.removeEventListener("visibilitychange", refresh);
      dialog.onclose = null;
      hide();
      root.remove();
    },
  };
};
