import React, { useEffect, useMemo, useState } from "react";
import { createClient } from "@supabase/supabase-js";
import { Sparkles, Trophy, Users, Music2, Crown, Copy, RefreshCw, ArrowLeft, Snowflake, Volume2 } from "lucide-react";

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;
const supabase = SUPABASE_URL && SUPABASE_KEY ? createClient(SUPABASE_URL, SUPABASE_KEY) : null;

const NAMES = ["Настя", "Сережа", "Вика", "Мама"];
const DEMO_QUESTIONS = [
  { round: "Новогодний разогрев", text: "Какой город традиционно считается родиной Деда Мороза в России?", options: ["Великий Устюг", "Кострома", "Вологда", "Архангельск"], answer: 0, points: 1, explanation: "Официальная резиденция российского Деда Мороза находится в Великом Устюге." },
  { round: "Мозг, проснись!", text: "Что становится больше, если его перевернуть вверх ногами?", options: ["Число 6", "Снежинка", "Ёлочная игрушка", "Часы"], answer: 0, points: 1, explanation: "Шестёрка превращается в девятку." },
  { round: "Киношный Новый год", text: "В каком фильме звучит фраза «Какая гадость эта ваша заливная рыба!»?", options: ["Карнавальная ночь", "Ирония судьбы, или С лёгким паром!", "Чародеи", "Джентльмены удачи"], answer: 1, points: 1, explanation: "Эту фразу произносит Ипполит в фильме «Ирония судьбы»." },
  { round: "Это вообще правда?", text: "Как называется боязнь пятницы 13-го?", options: ["Арахнофобия", "Параскеведекатриафобия", "Клаустрофобия", "Никтофобия"], answer: 1, points: 2, explanation: "Да, у этой фобии действительно есть такое длинное название." },
  { round: "Финальный замес", text: "Сколько лучей обычно изображают у классической снежинки?", options: ["4", "5", "6", "8"], answer: 2, points: 3, explanation: "Кристаллы льда обычно имеют шестикратную симметрию." }
];

const roundNames = ["Новогодний разогрев", "Мозг, проснись!", "Киношный Новый год", "Угадай мелодию", "Это вообще правда?", "Финальный замес"];

function getLocal(key) { try { return JSON.parse(localStorage.getItem(key) || "null"); } catch { return null; } }
function setLocal(key, value) { localStorage.setItem(key, JSON.stringify(value)); }
function makeCode() { return Math.random().toString(36).slice(2, 8).toUpperCase(); }
function makeToken() { return crypto.randomUUID(); }

export default function App() {
  const [page, setPage] = useState("home");
  const [mode, setMode] = useState("host");
  const [roomCode, setRoomCode] = useState("");
  const [room, setRoom] = useState(null);
  const [players, setPlayers] = useState([]);
  const [answers, setAnswers] = useState([]);
  const [playerName, setPlayerName] = useState("Настя");
  const [playerToken, setPlayerToken] = useState("");
  const [hostToken, setHostToken] = useState("");
  const [question, setQuestion] = useState(null);
  const [selected, setSelected] = useState(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [configError, setConfigError] = useState("");

  const connected = !!supabase;

  useEffect(() => {
    const saved = getLocal("nz_session");
    if (saved?.roomCode) {
      setRoomCode(saved.roomCode);
      setMode(saved.mode || "player");
      setPlayerName(saved.playerName || "Настя");
      setPlayerToken(saved.playerToken || "");
      setHostToken(saved.hostToken || "");
    }
  }, []);

  useEffect(() => {
    if (!roomCode || !connected) return;
    let active = true;
    const load = async () => {
      const { data, error } = await supabase.rpc("nz_get_state", {
        p_code: roomCode,
        p_player_token: playerToken || null,
        p_host_token: hostToken || null
      });
      if (!active) return;
      if (error) { setConfigError(error.message); return; }
      if (data?.room) {
        setRoom(data.room);
        setPlayers(data.players || []);
        setAnswers(data.answers || []);
        setQuestion(data.question || null);
        setConfigError("");
        if (data.room.status === "finished") setPage("result");
        else if (mode === "host") setPage("host");
        else setPage("player");
      }
    };
    load();
    const timer = setInterval(load, 1800);
    return () => { active = false; clearInterval(timer); };
  }, [roomCode, playerToken, hostToken, connected, mode]);

  const myAnswer = answers.find(a => a.is_mine);
  const answeredCount = new Set(answers.map(a => a.player_name)).size;
  const leaderboard = useMemo(() => [...players].sort((a, b) => (b.score || 0) - (a.score || 0)), [players]);

  async function rpc(name, args) {
    if (!supabase) throw new Error("Сначала подключите Supabase по инструкции в README.");
    const { data, error } = await supabase.rpc(name, args);
    if (error) throw error;
    return data;
  }

  async function createRoom() {
    setBusy(true); setNotice("");
    try {
      const code = makeCode();
      const token = makeToken();
      await rpc("nz_create_room", { p_code: code, p_host_token: token });
      setRoomCode(code); setHostToken(token); setPlayerToken(""); setMode("host");
      setLocal("nz_session", { roomCode: code, mode: "host", hostToken: token });
      setPage("host"); setNotice("Комната создана! Отправьте код игрокам.");
    } catch (e) { setNotice(e.message); }
    finally { setBusy(false); }
  }

  async function joinRoom() {
    setBusy(true); setNotice("");
    try {
      const token = makeToken();
      await rpc("nz_join_room", { p_code: roomCode.trim().toUpperCase(), p_name: playerName, p_player_token: token });
      setPlayerToken(token); setHostToken(""); setMode("player");
      setLocal("nz_session", { roomCode: roomCode.trim().toUpperCase(), mode: "player", playerName, playerToken: token });
      setPage("player"); setNotice("Ты в игре! Ждём остальных.");
    } catch (e) { setNotice(e.message); }
    finally { setBusy(false); }
  }

  async function hostAction(action, extra = {}) {
    setBusy(true); setNotice("");
    try {
      await rpc(action, { p_code: roomCode, p_host_token: hostToken, ...extra });
      setNotice("");
    } catch (e) { setNotice(e.message); }
    finally { setBusy(false); }
  }

  async function submitAnswer(index) {
    setSelected(index);
    try {
      await rpc("nz_submit_answer", { p_code: roomCode, p_player_token: playerToken, p_answer_index: index });
      setNotice("Ответ принят! Ждём остальных.");
    } catch (e) { setNotice(e.message); }
  }

  function leave() {
    localStorage.removeItem("nz_session");
    setPage("home"); setRoomCode(""); setRoom(null); setPlayers([]); setAnswers([]);
    setQuestion(null); setPlayerToken(""); setHostToken(""); setNotice("");
  }

  async function copyInvite() {
    const url = `${location.origin}${location.pathname}?room=${roomCode}`;
    try { await navigator.clipboard.writeText(url); setNotice("Ссылка скопирована!"); }
    catch { setNotice(`Код комнаты: ${roomCode}`); }
  }

  useEffect(() => {
    const code = new URLSearchParams(location.search).get("room");
    if (code) setRoomCode(code.toUpperCase());
  }, []);

  const answered = !!myAnswer;
  const isRevealed = room?.question_revealed;

  return (
    <div className="app-shell">
      <div className="snow snow-a">✦</div><div className="snow snow-b">❄</div><div className="snow snow-c">✧</div>
      <header className="topbar">
        <div className="brand"><span className="brand-mark">✦</span><span>НОВОГОДНИЙ <b>ЗАМЕС</b></span></div>
        <div className="top-tag"><Snowflake size={14} /> СЕМЕЙНОЕ ШОУ 2027</div>
      </header>

      {page === "home" && <main className="hero">
        <div className="eyebrow"><Sparkles size={15} /> БОЛЬШАЯ СЕМЕЙНАЯ БИТВА</div>
        <h1>НОВОГОДНИЙ<br /><em>ЗАМЕС</em></h1>
        <p className="hero-copy">Четыре игрока. Шесть раундов.<br />И только один станет легендой вечера.</p>
        <div className="hero-chips"><span>🎄 4 игрока</span><span>🎵 Угадай мелодию</span><span>🏆 Один победитель</span></div>
        <div className="home-actions">
          <button className="btn btn-gold" onClick={createRoom} disabled={busy}><Crown size={18} /> Создать игру</button>
          <div className="join-card">
            <div className="join-title"><Users size={17} /> ПРИСОЕДИНИТЬСЯ</div>
            <input value={roomCode} onChange={e => setRoomCode(e.target.value.toUpperCase())} placeholder="КОД КОМНАТЫ" maxLength={6} />
            <select value={playerName} onChange={e => setPlayerName(e.target.value)}>{NAMES.map(n => <option key={n}>{n}</option>)}</select>
            <button className="btn btn-outline" onClick={joinRoom} disabled={busy || roomCode.trim().length < 4}>Войти в игру</button>
          </div>
        </div>
        <div className="fineprint">Без таймера · Каждый отвечает со своего телефона</div>
      </main>}

      {page === "host" && <main className="dashboard">
        <div className="section-head"><div><div className="eyebrow">ПАНЕЛЬ ВЕДУЩЕГО</div><h2>Игровая комната</h2></div><button className="icon-btn" onClick={leave} title="Выйти"><ArrowLeft /></button></div>
        <div className="room-banner"><div><small>КОД КОМНАТЫ</small><strong>{roomCode}</strong></div><button className="copy-btn" onClick={copyInvite}><Copy size={16} /> Пригласить</button></div>
        <div className="panel-grid">
          <section className="panel"><div className="panel-title"><Users size={18} /> ИГРОКИ <span>{players.length}/4</span></div>
            <div className="player-list">{NAMES.map((n, i) => { const p = players.find(x => x.name === n); return <div className={`player-row ${p ? "online" : ""}`} key={n}><span className="avatar">{["🎅", "🦌", "☃️", "🎁"][i]}</span><b>{n}</b><span className="status">{p ? "В игре" : "Ожидаем"}</span><strong>{p?.score ?? 0}</strong></div> })}</div>
          </section>
          <section className="panel"><div className="panel-title"><Trophy size={18} /> ТЕКУЩИЙ РАУНД</div><div className="round-number">{room?.round_index ? `0${room.round_index}` : "—"}</div><div className="round-label">{room?.status === "lobby" ? "Ожидаем начала" : roundNames[(room?.round_index || 1) - 1] || "Финал"}</div>
            <div className="progress-track"><div style={{ width: `${Math.min(100, ((room?.question_index || 0) + 1) / 5 * 100)}%` }} /></div>
          </section>
        </div>
        {room?.status === "lobby" ? <section className="question-panel center">
          <div className="eyebrow">ВСЕ ГОТОВЫ К БИТВЕ?</div><h3>Собираем команду…</h3><p>Когда все четверо подключатся, можно начинать!</p>
          <button className="btn btn-gold" disabled={busy || players.length < 1} onClick={() => hostAction("nz_start_game")}>Начать игру <Sparkles size={17} /></button>
        </section> : <section className="question-panel">
          <div className="question-meta"><span>{question?.round || "НОВЫЙ ВОПРОС"}</span><span>{answeredCount}/{players.length} ответили</span></div>
          <h3>{question?.text || "Раунд завершён"}</h3>
          {question?.options && <div className="host-options">{question.options.map((o, i) => <div className={`host-option ${isRevealed && i === question.answer_index ? "correct" : ""}`} key={o}><b>{String.fromCharCode(65 + i)}</b>{o}</div>)}</div>}
          {isRevealed && <div className="explanation">✨ {question?.explanation}</div>}
          <div className="host-actions">
            {!isRevealed && question && <button className="btn btn-gold" onClick={() => hostAction("nz_reveal_answer")}>Показать ответ</button>}
            {isRevealed && <button className="btn btn-gold" onClick={() => hostAction("nz_next_question")}>Следующий вопрос →</button>}
          </div>
        </section>}
        <section className="panel leaderboard"><div className="panel-title"><Trophy size={18} /> ТАБЛИЦА РЕЗУЛЬТАТОВ</div>{leaderboard.map((p, i) => <div className="score-row" key={p.name}><span>{["🥇", "🥈", "🥉", "⭐"][i]}</span><b>{p.name}</b><strong>{p.score || 0} баллов</strong></div>)}</section>
      </main>}

      {page === "player" && <main className="player-view">
        <div className="player-top"><span className="eyebrow">НОВОГОДНИЙ ЗАМЕС</span><button className="icon-btn" onClick={leave}><ArrowLeft size={18} /></button></div>
        <div className="player-greeting"><div className="player-avatar">🎄</div><h2>Привет, {playerName}!</h2><p>Комната <b>{roomCode}</b> · Твой счёт: <b>{players.find(p => p.is_me)?.score || 0}</b></p></div>
        {room?.status === "lobby" && <div className="question-panel center"><div className="pulse-dot" /> <h3>Ты в игре!</h3><p>Ждём, пока ведущий начнёт новогоднюю битву.</p><div className="waiting-players">{players.map(p => <span key={p.name}>{p.name}</span>)}</div></div>}
        {room?.status === "playing" && question && !isRevealed && <div className="question-panel">
          <div className="question-meta"><span>{question.round}</span><span>{answered ? "ОТВЕТ ПРИНЯТ" : "ТВОЙ ВЫБОР"}</span></div>
          <h3>{question.text}</h3>
          <div className="answer-grid">{question.options.map((o, i) => <button key={o} className={`answer-option ${selected === i ? "selected" : ""}`} onClick={() => submitAnswer(i)} disabled={busy}><b>{String.fromCharCode(65 + i)}</b><span>{o}</span></button>)}</div>
          {answered && <div className="waiting-note"><Sparkles size={16} /> Ответ сохранён. Можно изменить выбор до раскрытия.</div>}
        </div>}
        {room?.status === "playing" && question && isRevealed && <div className="question-panel center">
          <div className="result-stamp">{myAnswer?.is_correct ? "🎉 ПРАВИЛЬНО!" : "✨ ОТВЕТ РАСКРЫТ"}</div>
          <h3>{question.text}</h3>
          <div className="correct-answer">{question.options[question.answer_index]}</div>
          <p>{question.explanation}</p>
          <div className="score-earned">{myAnswer?.is_correct ? `+${question.points} балл(а)` : "В следующий раз повезёт!"}</div>
          <div className="waiting-note">Ждём следующего вопроса от ведущего…</div>
        </div>}
        <section className="panel leaderboard"><div className="panel-title"><Trophy size={18} /> ТЕКУЩИЙ РЕЙТИНГ</div>{leaderboard.map((p, i) => <div className="score-row" key={p.name}><span>{["🥇", "🥈", "🥉", "⭐"][i]}</span><b>{p.name}</b><strong>{p.score || 0}</strong></div>)}</section>
      </main>}

      {page === "result" && <main className="hero result-page"><div className="eyebrow"><Trophy size={16} /> ИГРА ОКОНЧЕНА</div><h1>ВОТ ЭТО<br /><em>ЗАМЕС!</em></h1><div className="winner-card"><Crown size={32} /><small>ПОБЕДИТЕЛЬ</small><h2>{leaderboard[0]?.name || "Определяется…"}</h2><strong>{leaderboard[0]?.score || 0} баллов</strong></div><div className="panel leaderboard">{leaderboard.map((p, i) => <div className="score-row" key={p.name}><span>{["🥇", "🥈", "🥉", "⭐"][i]}</span><b>{p.name}</b><strong>{p.score || 0}</strong></div>)}</div><button className="btn btn-outline" onClick={leave}>На главную</button></main>}

      {notice && <div className="toast" onClick={() => setNotice("")}>{notice}</div>}
      {configError && <div className="toast error">{configError}</div>}
      {!connected && <div className="setup-warning">Демо-интерфейс: подключите Supabase по инструкции в README, чтобы включить общую игру.</div>}
      <footer>СДЕЛАНО С ✦ ДЛЯ САМОГО ТЁПЛОГО НОВОГО ГОДА</footer>
    </div>
  );
}