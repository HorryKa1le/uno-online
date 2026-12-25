// supabase/functions/table/index.ts
import { createClient } from "npm:@supabase/supabase-js@2";

// supabase/functions/_shared/game.ts
var colors = ["Красный", "Синий", "Зелёный", "Жёлтый"];
var avatars = [
  "🦊",
  "🐼",
  "🐯",
  "🐸",
  "🐺",
  "🐧",
  "🦁",
  "🐙",
  "🐲",
  "🦉",
  "🤖",
  "👾",
  "🦄",
  "🐱",
  "🐨",
  "🦖"
];
var avatarOK = (v) => Number.isInteger(v) && v >= 0 && v < avatars.length;
var modes = {
  classic: ["Классика", "Ваши правила с обменами на 0 и 7."],
  mercy: [
    "Без пощады",
    "По умолчанию до 50 карт. Любые штрафы складываются. Слоты и две Казни — правила в справке."
  ],
  flip: [
    "Переворот",
    "Карта ◐ меняет сторону всех карт. На тёмной стороне новые цвета и числа, +2 становится +5, а +4 становится +8."
  ]
};
var defaults = {
  mode: "classic",
  max: 10,
  time: 120,
  stack: true,
  again: true,
  uno: true,
  auto: true,
  locked: false
};
function room(code) {
  return {
    code,
    signal: crypto.randomUUID(),
    host: "",
    players: [],
    rules: { ...defaults },
    phase: "lobby",
    rev: 0,
    turn: 0,
    dir: 1,
    color: 0,
    dark: false,
    debt: 0,
    drawn: -1,
    deck: [],
    pile: [],
    end: 0,
    trial: null,
    tuning: { limit: 50, deal: 7, weights: {} },
    five: false,
    slot: null,
    race: "",
    spot: 0,
    effect: null,
    winner: "",
    log: [],
    ids: []
  };
}
function spinSlot(u) {
  return u < 0.01 ? "777" : u < 0.04 ? "🍋🍋🍋" : u < 0.16 ? "XXX" : u < 0.26 ? "🍒🍒⭐" : "🍋⭐🍒";
}
function base(c) {
  if (c % 1e3 === 168) return Math.floor(c % 1e4 / 1e3) * 25;
  c %= 1e3;
  if (c < 116 || c >= 156) return c;
  return Math.floor((c - 116) / 10) * 25 + (c - 116) % 10 * 2;
}
var isWild = (c) => base(c) % 200 >= 100;
var color = (c) => c >= 1e4 ? Math.floor(c / 1e4) - 1 : isWild(c) ? 4 : (Math.floor(base(c) % 200 / 25) + (c % 1e3 >= 400 ? 2 : 0)) % 4;
var flip = (c) => c >= 400 ? c - 200 : c + 200;
function face(c) {
  if (c % 1e3 === 168) return "0";
  c %= 1e3;
  if (c >= 156 && c < 168)
    return c < 162 ? "+5" : c === 164 ? "Моно" : c < 165 ? "Казнь" : c < 167 ? "777" : "+20";
  const dark = c >= 400, two = c >= 200;
  c = base(c) % 200;
  if (c >= 108) return c >= 112 ? "+10" : "+6";
  if (c >= 100) return c >= 104 ? dark ? "+8" : "+4" : "✦";
  if (two && [17, 18].includes(c % 25)) return "◐";
  if (dark && [19, 20].includes(c % 25)) return "+5";
  if (dark && c % 25 > 0 && c % 25 <= 16)
    return String(9 - Math.ceil(c % 25 / 2));
  const i = c % 25;
  return i < 19 ? String(Math.ceil(i / 2)) : ["+2", "⇄", "⊘"][Math.floor((i - 19) / 2)];
}
function copies(hand, card, mode) {
  if (!/^[0-9]$/.test(face(card))) return [card];
  return [
    card,
    ...hand.filter(
      (c) => c !== card && face(c) === face(card) && color(c) === color(card)
    )
  ].slice(0, mode === "mercy" ? 3 : 2);
}
function legal(r, c) {
  if (r.debt) return r.rules.stack && face(c).startsWith("+");
  return (r.drawn < 0 || c === r.drawn) && (isWild(c) || color(c) === r.color || face(c) === face(r.pile.at(-1)));
}
function shuffle(a) {
  for (let i = a.length - 1; i; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
function check(ok, msg = "Действие недоступно") {
  if (!ok) throw Error(msg);
}
function setPhoto(player, value) {
  if (value == null || value === "") {
    delete player.photo;
    delete player.photoId;
    return;
  }
  check(
    typeof value === "string" && value.length <= 16e3 && /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+=*$/.test(value),
    "Некорректное фото"
  );
  player.photo = value;
  player.photoId = crypto.randomUUID();
}
function view(r, id, known = []) {
  const { players, deck, ids, pile, ...rest } = r;
  const me = players.findIndex((p) => p.id === id);
  check(me >= 0, "Вы вышли из комнаты");
  const index = (key) => players.findIndex((p) => p.id === key);
  return {
    ...rest,
    now: Date.now(),
    me,
    hand: players[me].hand,
    pile: pile.slice(-3),
    host: index(r.host),
    race: index(r.race),
    winner: index(r.winner),
    players: players.map(
      ({ name, ready, online, hand, moves, taken, avatar, photo, photoId }, i) => ({
        photoId,
        photo: photoId && Array.isArray(known) && known.includes(photoId) ? void 0 : photo,
        avatar: avatar ?? i,
        name,
        ready,
        online,
        out: players[i].out ?? 0,
        count: players[i].out ? r.tuning?.limit ?? 50 : hand.length,
        moves,
        taken
      })
    )
  };
}
var tuneFaces = [
  "0",
  "1",
  "2",
  "3",
  "4",
  "5",
  "6",
  "7",
  "8",
  "9",
  "⇄",
  "⊘",
  "✦",
  "+2",
  "+4",
  "+5",
  "+6",
  "+10",
  "+20",
  "Казнь",
  "Моно",
  "777",
  "◐"
];
function act(r, id, a, t = Date.now(), admin = false) {
  r.tuning ??= { limit: 50, deal: 7, weights: {} };
  const limit = r.tuning.limit;
  function mix(cards) {
    if (!Object.keys(r.tuning.weights).length) return shuffle(cards);
    return cards.map((c) => ({
      c,
      rank: -Math.log(1 - Math.random()) / (r.tuning.weights[face(c)] ?? 1)
    })).sort((a2, b) => b.rank - a2.rank).map((x) => x.c);
  }
  r.rules.mode ??= "classic";
  const ps = r.players, k = a.kind;
  function log(text, name = "") {
    r.log.push({ text, name, time: t });
    if (r.log.length > 100) r.log.shift();
  }
  function bump() {
    r.rev++;
  }
  function clock() {
    r.end = r.rules.time ? t + r.rules.time * 1e3 : 0;
  }
  function advance(i, d) {
    do {
      i = (i + d + ps.length) % ps.length;
    } while (ps[i].out);
    return i;
  }
  function next(n = 1) {
    if (r.phase === "done") return;
    while (n-- > 0) r.turn = advance(r.turn, r.dir);
    r.drawn = -1;
    clock();
  }
  function take(p2, n) {
    let i = 0;
    for (; i < n; i++) {
      if (!r.deck.length) {
        if (r.pile.length <= 1) break;
        const top = r.pile.pop();
        r.deck = mix(r.pile);
        r.pile = [top];
      }
      p2.hand.push(r.deck.pop() % 1e4);
      if (r.rules.mode === "mercy" && p2.hand.length >= limit) {
        i++;
        break;
      }
    }
    p2.taken += i;
    log(p2.name + " берёт карт: " + i);
    eliminate(p2);
  }
  function eliminate(p2) {
    if (r.rules.mode === "mercy" && p2.hand.length >= limit) {
      p2.out = ps.filter((x) => !x.out).length;
      r.deck = mix([...r.deck, ...p2.hand]);
      p2.hand = [];
      log(p2.name + " выбывает · " + limit + " карт");
      if (p2.out === 2) {
        const winner = ps.find((x) => !x.out);
        r.winner = winner.id;
        r.phase = "done";
        r.race = "";
        r.end = r.debt = 0;
        log("Победа · " + winner.name);
      }
    }
  }
  function host() {
    if (!ps.some((p2) => p2.id === r.host && p2.online))
      r.host = ps.find((p2) => p2.online)?.id || ps[0]?.id || "";
  }
  let p = ps.find((p2) => p2.id === id);
  if (k === "join" && !p) {
    check(r.phase === "lobby", "Игра уже началась или комната закрыта");
    check(!r.rules.locked, "Вход закрыт ведущим");
    check(ps.length < r.rules.max, "Комната заполнена");
    check(
      typeof a.name === "string" && a.name.trim() && a.name.length <= 18,
      "Введите имя до 18 символов"
    );
    check(
      !/ерасыл|era/iu.test(a.name.normalize("NFKC")),
      "Этот ник недоступен. Выберите другой"
    );
    check(
      admin || a.name.trim().toLowerCase() !== "mradmin",
      "Имя администратора зарезервировано"
    );
    check(!ps.some((x) => x.name === a.name.trim()), "Имя уже занято");
    p = {
      id,
      name: a.name.trim(),
      avatar: avatarOK(a.avatar) ? a.avatar : ps.length,
      ready: false,
      online: true,
      seen: t,
      hand: [],
      moves: 0,
      taken: 0
    };
    setPhoto(p, a.photo);
    ps.push(p);
    log(p.name + " входит в комнату");
    bump();
  }
  check(p, "Войдите в комнату");
  if (k !== "read") {
    p.seen = t;
    if (!p.online) {
      p.online = true;
      bump();
    }
  }
  for (const x of ps)
    if (x.online && t - x.seen > 48e3) {
      x.online = false;
      bump();
    }
  host();
  function uno(i) {
    if (r.phase === "play" && r.rules.uno && ps[i].hand.length === 1) {
      r.race = ps[i].id;
      r.spot = Math.random();
    }
  }
  function reward(cards, col) {
    const slot = r.slot;
    const actor = ps[slot.actor], other = ps[slot.target];
    if (slot.result === "777") {
      check(Number.isInteger(col) && col >= 0 && col < 4, "Выберите цвет");
      r.color = col;
      log("Джекпот · " + colors[col] + " · остальным +5");
      for (const x of ps) if (x !== actor && !x.out) take(x, 5);
      next(0);
    } else {
      check(
        Array.isArray(cards) && cards.length === Math.min(5, actor.hand.length) && new Set(cards).size === cards.length && cards.every((c) => actor.hand.includes(c)),
        "Выберите карты"
      );
      actor.hand = actor.hand.filter((c) => !cards.includes(c));
      other.hand.push(...cards);
      log(actor.name + " передаёт " + cards.length + " карт → " + other.name);
      eliminate(other);
      next();
      if (!actor.hand.length) {
        r.phase = "done";
        r.end = 0;
        r.winner = actor.id;
        log("Победа · " + actor.name);
      }
    }
    slot.pending = false;
    uno(slot.actor);
  }
  if (r.phase === "play" && r.slot?.pending && t >= r.end) {
    reward(ps[r.turn].hand.slice(0, 5), r.color);
    bump();
    return;
  }
  function pull() {
    const trial = r.trial, victim = ps[r.turn];
    take(victim, 1);
    trial.count++;
    const c = victim.hand.at(-1);
    if (victim.out || c == null || color(c) === trial.col && /^[0-9]$/.test(face(c)) === trial.numeric) {
      r.trial = null;
      log("Казнь завершена · " + trial.count + " карт");
      next();
    } else clock();
  }
  function finishFive() {
    r.five = false;
    if (r.phase !== "play") return;
    if (ps[r.turn].out) next();
    else clock();
    const actor = ps[r.effect.actor];
    if (r.rules.uno && actor.hand.length === 1) {
      r.race = actor.id;
      r.spot = Math.random();
    }
  }
  if (r.phase === "play" && r.five && t >= r.end) {
    log("На пятёрку никто не нажал");
    finishFive();
    bump();
    return;
  }
  if (!r.slot?.pending && !r.five && r.phase === "play" && (r.end && t >= r.end || !ps[r.turn].online && t - ps[r.turn].seen > 6e4)) {
    if (r.trial) {
      pull();
      bump();
      return;
    }
    log("Время хода истекло");
    if (r.debt || r.rules.auto && r.drawn < 0) take(ps[r.turn], r.debt || 1);
    r.debt = 0;
    r.race = "";
    next();
    bump();
    return;
  }
  if (["join", "read", "ping"].includes(k)) return;
  check(typeof a.op === "string" && a.op.length <= 64);
  if (r.ids.includes(a.op)) return;
  check(r.phase !== "closed", "Комната закрыта");
  const seatUpdate = k === "ready" && r.phase === "lobby" && typeof a.ready === "boolean";
  if (k !== "chat" && k !== "avatar" && !seatUpdate)
    check(a.rev === r.rev, "Состояние изменилось. Повторите действие");
  const isHost = id === r.host;
  if (k === "avatar") {
    check(avatarOK(a.avatar), "Выберите аватар");
    setPhoto(p, a.photo);
    p.avatar = a.avatar;
  } else if (k === "chat") {
    check(typeof a.text === "string" && a.text.trim() && a.text.length <= 240);
    log(a.text.trim(), p.name);
  } else if (k === "close") {
    check(isHost);
    r.phase = "closed";
    for (const member of ps) setPhoto(member, null);
  } else if (k === "leave") {
    log(p.name + " выходит");
    if (r.phase === "play" || r.phase === "done") {
      p.online = false;
      p.seen = t - 61e3;
    } else ps.splice(ps.indexOf(p), 1);
    host();
    if (!ps.length) r.phase = "closed";
  } else if (k === "reset") {
    check(isHost && r.phase === "done");
    r.five = false;
    r.slot = null;
    r.trial = null;
    r.phase = "lobby";
    r.winner = "";
    r.players = ps.filter((x) => x.online);
    for (const x of ps) {
      delete x.out;
      x.ready = false;
      x.hand = [];
    }
  } else if (r.phase === "lobby") {
    if (k === "ready") p.ready = seatUpdate ? a.ready : !p.ready;
    else if (k === "tune") {
      check(admin && isHost, "Только администратор комнаты");
      const { limit: limit2, deal, weights } = a.tuning || {};
      check(
        Number.isInteger(limit2) && limit2 >= 10 && limit2 <= 50 && Number.isInteger(deal) && deal >= 2 && deal <= 9 && weights && typeof weights === "object",
        "Проверьте лимиты"
      );
      const clean = {};
      for (const [key, v] of Object.entries(weights)) {
        check(
          tuneFaces.includes(key) && typeof v === "number" && Number.isFinite(v) && v >= 0.1 && v <= 5
        );
        if (v !== 1) clean[key] = v;
      }
      r.tuning = { limit: limit2, deal, weights: clean };
      log("Администратор изменил настройки колоды");
    } else if (k === "rules") {
      check(isHost);
      const q = { ...a.rules, mode: a.rules?.mode ?? "classic" };
      check(
        typeof q.mode === "string" && Object.hasOwn(modes, q.mode),
        "Неизвестный режим"
      );
      if (q.mode === "mercy") q.stack = true;
      check(
        Number.isInteger(q.max) && q.max >= Math.max(2, ps.length) && q.max <= 10 && [0, 30, 60, 90, 120].includes(q.time)
      );
      for (const key of Object.keys(defaults)) {
        check(typeof q[key] === typeof defaults[key]);
        Object.assign(r.rules, { [key]: q[key] });
      }
    } else {
      check(
        k === "start" && isHost && ps.filter((x) => x.online).length >= 2,
        "Нужны два игрока онлайн"
      );
      r.players = ps.filter((x) => x.online);
      r.slot = null;
      r.deck = mix(
        Array.from(
          { length: r.rules.mode === "mercy" ? 507 : 108 },
          (_, i) => r.rules.mode === "mercy" ? Math.floor(i / 169) * 1e3 + i % 169 : i + (r.rules.mode === "flip" ? 200 : 0)
        )
      );
      r.five = false;
      r.dark = false;
      for (const x of r.players) {
        delete x.out;
        x.hand = r.deck.splice(-r.tuning.deal);
        x.moves = x.taken = 0;
      }
      if (r.rules.mode === "mercy" && isWild(r.deck.at(-1)))
        r.deck.push(
          ...r.deck.splice(
            r.deck.findIndex((c2) => !isWild(c2)),
            1
          )
        );
      if (face(r.deck.at(-1)) === "◐") {
        const i = r.deck.findIndex((c2) => face(c2) !== "◐");
        r.deck.push(...r.deck.splice(i, 1));
      }
      const c = r.deck.pop(), f = face(c);
      r.phase = "play";
      r.effect = null;
      r.pile = [c];
      r.turn = Math.floor(Math.random() * r.players.length);
      r.dir = f === "⇄" ? -1 : 1;
      r.color = isWild(c) ? Math.floor(Math.random() * 4) : color(c);
      r.debt = f.startsWith("+") ? Number(f) : 0;
      r.drawn = -1;
      clock();
      log("Старт · " + colors[r.color] + " " + f);
      if (f === "⊘" || f === "⇄" && r.players.length === 2) next();
    }
  } else {
    check(r.phase === "play");
    check(!p.out, "Вы наблюдаете за партией");
    if (r.slot?.pending) {
      check(k === "reward" && ps[r.slot.actor] === p);
      reward(a.cards, a.color);
    } else if (r.five) {
      check(k === "five", "Нажмите на пятёрку справа");
      log(p.name + " первым нажимает на 5 · остальным +1");
      for (const x of ps) if (x !== p && !x.out) take(x, 1);
      finishFive();
    } else if (k === "race") {
      const target = ps.find((x) => x.id === r.race);
      check(target, "Событие уже завершено");
      if (target === p) log(p.name + " говорит UNO!");
      else {
        log(p.name + " ловит " + target.name + " · штраф +2");
        take(target, 2);
      }
      r.race = "";
    } else {
      check(ps[r.turn] === p, "Сейчас чужой ход");
      if (r.trial) {
        check(k === "draw", "Берите по одной карте");
        pull();
      } else if (k === "draw") {
        check(r.drawn < 0);
        const n = p.hand.length;
        take(p, r.debt || 1);
        const last = p.hand.at(-1);
        if (!p.out && !r.debt && r.rules.again && p.hand.length > n && legal(r, last))
          r.drawn = last;
        else next();
        r.debt = 0;
      } else if (k === "pass") {
        check(r.drawn >= 0);
        next();
      } else {
        const c = a.card;
        check(
          k === "play" && p.hand.includes(c) && legal(r, c),
          "Карта не подходит"
        );
        const f = face(c), col = isWild(c) ? a.color : color(c);
        check(Number.isInteger(col) && col >= 0 && col < 4, "Выберите цвет");
        const count = a.count === void 0 ? 1 : a.count;
        const batch = copies(p.hand, c, r.rules.mode);
        check(
          Number.isInteger(count) && count >= 1 && count <= batch.length,
          "Неверное количество одинаковых карт"
        );
        const actor = ps.indexOf(p);
        const target = a.target ?? -1;
        check(
          target === -1 || f === "7" && p.hand.length > count && Number.isInteger(target) && target >= 0 && target < ps.length && target !== actor && !ps[target].out,
          "Выберите соперника"
        );
        if (f === "Казнь")
          check(typeof a.numeric === "boolean", "Выберите тип карты");
        p.moves++;
        for (const card of batch.slice(0, count)) {
          p.hand.splice(p.hand.indexOf(card), 1);
          r.pile.push(card);
        }
        r.color = col;
        log(
          p.name + " → " + f + (count > 1 ? " ×" + count : "") + " · " + colors[col]
        );
        let recipient = actor;
        const single = p.hand.length === 1;
        r.race = "";
        if (p.hand.length && f === "0") {
          const hands = ps.map((x) => x.hand);
          for (let i = 0; i < ps.length; i++)
            if (!ps[i].out) ps[advance(i, -r.dir)].hand = hands[i];
          recipient = advance(actor, -r.dir);
          log(
            "0 · Все передают карты " + (r.dir === 1 ? "против часовой стрелки" : "по часовой стрелке")
          );
        } else if (target !== -1) {
          [p.hand, ps[target].hand] = [ps[target].hand, p.hand];
          recipient = target;
          log("7 · Обмен: " + p.name + " ↔ " + ps[target].name);
        }
        if (f === "◐" && p.hand.length) {
          r.dark = !r.dark;
          for (const member of ps) member.hand = member.hand.map(flip);
          r.deck = r.deck.map(flip);
          r.pile = r.pile.map(flip);
          r.color = color(r.pile.at(-1));
          log(
            r.dark ? "Переворот · тёмная сторона" : "Переворот · светлая сторона"
          );
        }
        r.effect = { count, seq: r.rev + 1, actor, card: c, target };
        if (f === "⇄") r.dir *= -1;
        if (f.startsWith("+")) r.debt += Number(f);
        next(
          f === "⊘" || f === "⇄" && ps.filter((x) => !x.out).length === 2 ? 2 : 1
        );
        if (!p.hand.length) {
          r.phase = "done";
          r.winner = id;
          r.end = r.debt = 0;
          log("Победа · " + p.name);
        } else if (f === "Моно") {
          const shade = 1 + Math.floor(Math.random() * 4);
          const victim = ps[r.turn];
          victim.hand = victim.hand.map(
            (x) => /^[0-9]$/.test(face(x)) ? shade * 1e4 + x % 1e4 : x
          );
          log("Моно · " + victim.name + " получает один цвет для всех цифр");
          uno(actor);
        } else if (f === "Казнь") {
          log(
            "Казнь · " + colors[col] + (a.numeric ? " · цифра" : " · действие")
          );
          r.trial = { numeric: a.numeric, col, count: 0 };
          clock();
          uno(actor);
        } else if (f === "777") {
          const result = spinSlot(Math.random());
          let opposite = actor;
          for (let i = 0; i < Math.floor(ps.filter((x) => !x.out).length / 2); i++)
            opposite = advance(opposite, 1);
          const pending = result === "777" || result === "🍋🍋🍋";
          r.slot = { seq: r.rev + 1, actor, result, target: opposite, pending };
          log("Слоты · " + p.name + " · " + result);
          if (pending) {
            r.turn = actor;
            r.end = t + 3e4;
          } else {
            if (result === "🍒🍒⭐") {
              r.turn = actor;
              log("Вишни · ещё ход");
            } else take(p, result === "XXX" ? 9 : 1);
            uno(actor);
          }
        } else if (f === "5") {
          r.five = true;
          r.end = t + 1e4;
          log("Пятёрка · нажмите первым!");
        } else if (single && r.rules.uno) {
          r.race = ps[recipient].id;
          r.spot = Math.random();
        }
      }
      if (k !== "play") r.race = "";
    }
  }
  r.ids.push(a.op);
  if (r.ids.length > 256) r.ids.shift();
  if (k !== "chat" && k !== "avatar") bump();
}

// supabase/functions/_shared/service.ts
async function request(db, id, a, admin = false) {
  const create = a.kind === "create";
  for (let n = 0; n < 12; n++) {
    const code = create ? String(1e5 + Math.floor(Math.random() * 9e5)) : a.code;
    if (typeof code !== "string" || !/^\d{6}$/.test(code))
      throw Error("Код состоит из шести цифр");
    const row = create ? null : await db.get(code);
    if (!row && !create) throw Error("Комната не найдена");
    const r = row?.data || room(code), before = r.rev;
    if (create) {
      if (!Number.isInteger(a.max) || a.max < 2 || a.max > 10)
        throw Error("Нужно от 2 до 10 мест");
      r.rules.max = a.max;
    }
    act(r, id, create ? { ...a, kind: "join" } : a, Date.now(), admin);
    const notify = r.rev !== before || a.kind === "chat" || a.kind === "avatar";
    if (a.kind === "read" && !notify || await db.put(r, row?.version || 0, notify))
      return a.kind === "leave" ? null : {
        ...view(r, id, a.known),
        version: (row?.version || 0) + (a.kind === "read" && !notify ? 0 : 1)
      };
  }
  throw Error("Повторите попытку");
}

// supabase/functions/table/index.ts
var headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "apikey, authorization, content-type, x-client-info",
  "Content-Type": "application/json"
};
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  try {
    const client = createClient(
      Deno.env.get("SUPABASE_URL"),
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")
    );
    const {
      data: { user }
    } = await client.auth.getUser(
      (req.headers.get("authorization") || "").replace(/^Bearer /i, "")
    );
    if (!user) throw Error("Войдите снова");
    const body = await req.text();
    if (body.length > 18e3) throw Error("Запрос слишком длинный");
    const action = JSON.parse(body);
    const admin = user.id === "831b8eca-0f16-42e4-a147-423dee399a0a" && !user.is_anonymous;
    const profile = admin ? "MrAdmin" : user.app_metadata?.player_login;
    if (action.kind === "profile")
      return new Response(JSON.stringify({ admin, login: profile || "" }), {
        headers
      });
    if (action.kind === "newPlayer") {
      if (!admin) throw Error("Нет доступа");
      const { login, password } = action;
      if (typeof login !== "string" || !/^[a-zA-Z0-9_-]{3,18}$/.test(login) || /era|^mradmin$/i.test(login))
        throw Error("Недоступный логин");
      if (typeof password !== "string" || password.length < 8 || password.length > 72)
        throw Error("Пароль от 8 до 72 символов");
      const { error } = await client.auth.admin.createUser({
        email: login.toLowerCase() + "@uno-online.invalid",
        password,
        email_confirm: true,
        app_metadata: { player_login: login }
      });
      if (error)
        throw Error("Не удалось создать игрока. Проверьте логин и пароль");
      return new Response(JSON.stringify({ ok: true }), { headers });
    }
    if (profile) action.name = profile;
    const result = await request(
      {
        async get(code) {
          const { data, error } = await client.from("rooms").select("data,version").eq("code", code).maybeSingle();
          if (error) throw Error("Ошибка чтения");
          return data;
        },
        async put(r, v, notify) {
          const { data, error } = await client.rpc("save_room", {
            payload: r,
            expected: v,
            notify_clients: notify
          });
          if (error) throw Error("Ошибка сохранения");
          return data;
        }
      },
      user.id,
      action,
      admin
    );
    return new Response(JSON.stringify(result), { headers });
  } catch (e) {
    return new Response(
      JSON.stringify({ error: e instanceof Error ? e.message : "Ошибка" }),
      { headers }
    );
  }
});
