
import React, { useEffect, useMemo, useState } from "react";
import { createClient } from "@supabase/supabase-js";
import {
  Sparkles, Trophy, Users, Crown, Copy, ArrowLeft, Snowflake
} from "lucide-react";

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;
const supabase = SUPABASE_URL && SUPABASE_KEY
  ? createClient(SUPABASE_URL, SUPABASE_KEY)
  : null;

const roundNames = [
  "Новогодний разогрев",
  "Мозг, проснись!",
  "Киношный Новый год",
  "Угадай мелодию",
  "Это вообще правда?",
  "Финальный замес"
];

function getLocal(key) {
  try {
    return JSON.parse(localStorage.getItem(key) || "null");
  } catch {
    return null;
  }
}

function setLocal(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

function makeCode() {
  return Math.random().toString(36).slice(2, 8).toUpperCase();
}

function makeToken() {
  return crypto.randomUUID();
}

export default function App() {
  const [page, setPage] = useState("home");
  const [mode, setMode] = useState("");
  const [roomCode, setRoomCode] = useState("");
  const [room, setRoom] = useState(null);
  const [players, setPlayers] = useState([]);
  const [answers, setAnswers] = useState([]);
  const [playerName, setPlayerName] = useState("");
  const [playerToken, setPlayerToken] = useState("");
  const [hostToken, setHostToken] = useState("");
  const [maxPlayers, setMaxPlayers] = useState(4);
  const [question, setQuestion] = useState(null);
  const [selected, setSelected] = useState(null);
  useEffect(() => {
    setSelected(null);
  }, [question?.id, roomCode]);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [configError, setConfigError] = useState("");

  const connected = !!supabase;

  useEffect(() => {
    const saved = getLocal("nz_session");

    if (saved?.roomCode) {
      setRoomCode(saved.roomCode);
      setMode(saved.mode || "");
      setPlayerName(saved.playerName || "");
      setPlayerToken(saved.playerToken || "");
      setHostToken(saved.hostToken || "");
      setPage(saved.mode === "screen" ? "screen" : "home");
    }

    const code = new URLSearchParams(location.search).get("room");
    if (code) setRoomCode(code.toUpperCase());
  }, []);


  useEffect(() => {
    if (!roomCode || !connected || !mode) return;

    let active = true;

    const load = async () => {
      const { data, error } = await supabase.rpc("nz_get_state", {
        p_code: roomCode,
        p_player_token: playerToken || null,
        p_host_token: mode === "screen" ? hostToken : null
      });

      if (!active) return;

      if (error) {
        setConfigError(error.message);
        return;
      }

      if (data?.room) {
        setRoom(data.room);
        setPlayers(data.players || []);
        setAnswers(data.answers || []);
        setQuestion(data.question || null);
        setConfigError("");

        const nextMode = mode === "screen"
          ? "screen"
          : (data.players?.find(p => p.is_me)?.is_host ? "host" : "player");

        if (mode !== "screen" && nextMode !== mode) {
          setMode(nextMode);

          const saved = getLocal("nz_session");
          if (saved?.roomCode === roomCode) {
            setLocal("nz_session", { ...saved, mode: nextMode });
          }
        }

        if (data.room.status === "finished") {
          setPage("result");
        } else if (nextMode === "screen") {
          setPage("screen");
        } else if (nextMode === "host") {
          setPage("host");
        } else {
          setPage("player");
        }
      }
    };

    load();
    const timer = setInterval(load, 1500);

    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [roomCode, playerToken, hostToken, connected, mode]);


  const myAnswer = answers.find(
    a => a.is_mine && a.question_id === question?.id
  );
  const answeredCount = new Set(answers.map(a => a.player_name)).size;
  const leaderboard = useMemo(
    () => [...players].sort((a, b) => (b.score || 0) - (a.score || 0)),
    [players]
  );

  const answered = !!myAnswer;
  const isRevealed = room?.question_revealed;

  async function rpc(name, args) {
    if (!supabase) {
      throw new Error("Supabase не подключён.");
    }

    const { data, error } = await supabase.rpc(name, args);
    if (error) throw error;
    return data;
  }

  async function createRoom() {
    setBusy(true);
    setNotice("");

    try {
      const code = makeCode();
      const token = makeToken();

      await rpc("nz_create_room", {
        p_code: code,
        p_host_token: token,
        p_max_players: maxPlayers
      });

      setRoomCode(code);
      setHostToken(token);
      setPlayerToken("");
      setMode("screen");

      setLocal("nz_session", {
        roomCode: code,
        mode: "screen",
        hostToken: token
      });

      setPage("screen");
      setNotice("Комната создана! Подключайте игроков с телефонов.");
    } catch (e) {
      setNotice(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function joinRoom() {
    setBusy(true);
    setNotice("");

    try {
      const code = roomCode.trim().toUpperCase();
      const name = playerName.trim();
      const token = makeToken();

      if (!name) {
        throw new Error("Сначала введи своё имя.");
      }

      const result = await rpc("nz_join_room", {
        p_code: code,
        p_name: name,
        p_player_token: token
      });

      const newMode = result?.is_host ? "host" : "player";

      setRoomCode(code);
      setPlayerToken(token);
      setHostToken("");
      setMode(newMode);

      setLocal("nz_session", {
        roomCode: code,
        mode: newMode,
        playerName: name,
        playerToken: token
      });

      setPage(newMode);
      setNotice(
        newMode === "host"
          ? "Ты первый! Теперь ты ведущий."
          : "Ты в игре! Ждём начала."
      );
    } catch (e) {
      setNotice(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function hostAction(action) {
    setBusy(true);
    setNotice("");

    try {
      await rpc(action, {
        p_code: roomCode,
        p_host_token: playerToken
      });
    } catch (e) {
      setNotice(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function submitAnswer(index) {
    setSelected(index);
    setBusy(true);
    setNotice("");

    try {
      await rpc("nz_submit_answer", {
        p_code: roomCode,
        p_player_token: playerToken,
        p_answer_index: index
      });

      setNotice("Ответ принят!");
    } catch (e) {
      setSelected(null);
      setNotice(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function leave() {
    setBusy(true);

    try {
      if (mode !== "screen" && playerToken && roomCode) {
        await rpc("nz_leave_room", {
          p_code: roomCode,
          p_player_token: playerToken
        });
      }

      localStorage.removeItem("nz_session");

      setPage("home");
      setMode("");
      setRoomCode("");
      setRoom(null);
      setPlayers([]);
      setAnswers([]);
      setQuestion(null);
      setPlayerToken("");
      setHostToken("");
      setSelected(null);
      setNotice("");
    } catch (e) {
      setNotice("Не удалось выйти из комнаты: " + e.message);
    } finally {
      setBusy(false);
    }
  }

  async function copyInvite() {
    try {
      await navigator.clipboard.writeText(String(roomCode).toUpperCase());
      setNotice("Код комнаты скопирован!");
    } catch {
      setNotice(`Код комнаты: ${roomCode}`);
    }
  }

  const roomInfo = (
    <div className="room-banner">
      <div>
        <small>КОД КОМНАТЫ</small>
        <strong>{String(roomCode).toUpperCase()}</strong>
      </div>
      <button className="copy-btn" onClick={copyInvite}>
        <Copy size={16} /> Скопировать код
      </button>
    </div>
  );

  const playerList = (
    <section className="panel">
      <div className="panel-title">
        <Users size={18} /> ИГРОКИ
        <span>{players.length}/{room?.max_players || maxPlayers}</span>
      </div>
      <div className="player-list">
        {players.map((p, i) => (
          <div className="player-row online" key={p.name}>
            <span className="avatar">
              {["🎅", "🦌", "☃️", "🎁", "⭐", "🎄"][i]}
            </span>
            <b>{p.name}</b>
            <span className="status">
              {i === 0 ? "Ведущий" : "В игре"}
            </span>
            <strong>{p.score || 0}</strong>
          </div>
        ))}
      </div>
    </section>
  );

  const questionScreen = (
    <section className="question-panel">
      <div className="question-meta">
        <span>{question?.round || "НОВЫЙ ВОПРОС"}</span>
        <span>{answeredCount}/{players.length} ответили</span>
      </div>

      <h3>{question?.text || "Ожидаем следующий вопрос"}</h3>

      {question?.options && (
        <div className="host-options">
          {question.options.map((option, i) => (
            <div
              className={`host-option ${isRevealed && i === question.answer_index ? "correct" : ""
                }`}
              key={option}
            >
              <b>{String.fromCharCode(65 + i)}</b>
              {option}
            </div>
          ))}
        </div>
      )}

      {isRevealed && (
        <div className="explanation">
          ✨ {question?.explanation}
        </div>
      )}
    </section>
  );

  const playerAnswers = (
    <div className="answer-grid">
      {question?.options?.map((option, i) => (
        <button
          key={option}
          className={`answer-option ${selected === i ? "selected" : ""}`}
          onClick={() => submitAnswer(i)}
          disabled={busy || isRevealed}
        >
          <b>{String.fromCharCode(65 + i)}</b>
          <span>{option}</span>
        </button>
      ))}
    </div>
  );

  return (
    <div className="app-shell">
      <div className="snow snow-a">✦</div>
      <div className="snow snow-b">❄</div>
      <div className="snow snow-c">✧</div>

      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">✦</span>
          <span>НОВОГОДНИЙ <b>ЗАМЕС</b></span>
        </div>
        <div className="top-tag">
          <Snowflake size={14} /> СЕМЕЙНОЕ ШОУ 2027
        </div>
      </header>

      {page === "home" && (
        <main className="hero">
          <div className="eyebrow">
            <Sparkles size={15} /> БОЛЬШАЯ СЕМЕЙНАЯ БИТВА
          </div>

          <h1>НОВОГОДНИЙ<br /><em>ЗАМЕС</em></h1>

          <p className="hero-copy">
            До шести игроков. Шесть раундов.<br />
            И только один станет легендой вечера.
          </p>

          <div className="hero-chips">
            <span>🎄 1–6 игроков</span>
            <span>🎵 Угадай мелодию</span>
            <span>🏆 Один победитель</span>
          </div>

          <div className="home-actions">
            <div className="join-card">
              <div className="join-title">
                <Crown size={17} /> СОЗДАТЬ КОМНАТУ
              </div>

              <label>Количество игроков, включая ведущего</label>
              <select
                value={maxPlayers}
                onChange={e => setMaxPlayers(Number(e.target.value))}
              >
                {[1, 2, 3, 4, 5, 6].map(n => (
                  <option value={n} key={n}>{n} {n === 1 ? "игрок" : "игроков"}</option>
                ))}
              </select>

              <button
                className="btn btn-gold"
                onClick={createRoom}
                disabled={busy}
              >
                <Crown size={18} /> Создать комнату
              </button>
            </div>

            <div className="join-card">
              <div className="join-title">
                <Users size={17} /> ПРИСОЕДИНИТЬСЯ
              </div>

              <input
                value={roomCode}
                onChange={e => setRoomCode(e.target.value.toUpperCase())}
                placeholder="КОД КОМНАТЫ"
                maxLength={6}
              />

              <input
                value={playerName}
                onChange={e => setPlayerName(e.target.value)}
                placeholder="ТВОЁ ИМЯ"
                maxLength={24}
              />

              <button
                className="btn btn-outline"
                onClick={joinRoom}
                disabled={busy || roomCode.trim().length !== 6 || !playerName.trim()}
              >
                Войти в игру
              </button>
            </div>
          </div>

          <div className="fineprint">
            Влетаем в 2027
          </div>
        </main>
      )}

      {page === "screen" && (
        <main className="dashboard">
          <div className="section-head">
            <div>
              <div className="eyebrow">БОЛЬШОЙ ИГРОВОЙ ЭКРАН</div>
              <h2>Новогодняя битва</h2>
            </div>
            <button className="icon-btn" onClick={leave} title="Выйти">
              <ArrowLeft />
            </button>
          </div>

          {roomInfo}

          <div className="panel-grid">
            {playerList}

            <section className="panel">
              <div className="panel-title">
                <Trophy size={18} /> ТЕКУЩИЙ РАУНД
              </div>
              <div className="round-number">
                {room?.round_index ? `0${room.round_index}` : "—"}
              </div>
              <div className="round-label">
                {room?.status === "lobby"
                  ? "Ожидаем игроков"
                  : roundNames[(room?.round_index || 1) - 1] || "Финал"}
              </div>
            </section>
          </div>

          {room?.status === "lobby" ? (
            <section className="question-panel center">
              <div className="eyebrow">ВСЕ ГОТОВЫ К БИТВЕ?</div>
              <h3>Собираем команду…</h3>
              <p>
                Подключитесь с телефонов. Ведущий — первый вошедший игрок.
              </p>
              <h2>{players.length}/{room?.max_players || maxPlayers}</h2>
            </section>
          ) : questionScreen}

          <section className="panel leaderboard">
            <div className="panel-title">
              <Trophy size={18} /> ТАБЛИЦА РЕЗУЛЬТАТОВ
            </div>
            {leaderboard.map((p, i) => (
              <div className="score-row" key={p.name}>
                <span>{["🥇", "🥈", "🥉", "⭐", "🎄", "❄️"][i]}</span>
                <b>{p.name}</b>
                <strong>{p.score || 0} баллов</strong>
              </div>
            ))}
          </section>
        </main>
      )}

      {page === "host" && (
        <main className="dashboard">
          <div className="section-head">
            <div>
              <div className="eyebrow">ТЫ ВЕДУЩИЙ И ИГРОК</div>
              <h2>Привет, {playerName}!</h2>
            </div>
            <button className="icon-btn" onClick={leave}>
              <ArrowLeft />
            </button>
          </div>

          {roomInfo}
          {playerList}

          {room?.status === "lobby" ? (
            <section className="question-panel center">
              <div className="pulse-dot" />
              <h3>Ты ведущий!</h3>
              <p>Дождись подключения всех игроков.</p>
              <p>{players.length}/{room?.max_players} игроков</p>
              <button
                className="btn btn-gold"
                disabled={busy || players.length !== room?.max_players}
                onClick={() => hostAction("nz_start_game")}
              >
                Начать игру <Sparkles size={17} />
              </button>
            </section>
          ) : (
            <>
              {questionScreen}

              {question && !isRevealed && (
                <section className="question-panel">
                  <div className="eyebrow">ТВОЙ ОТВЕТ, ВЕДУЩИЙ</div>
                  {playerAnswers}
                  {answered && (
                    <div className="waiting-note">
                      Ответ принят! Ждём остальных.
                    </div>
                  )}
                  <button
                    className="btn btn-gold"
                    disabled={busy || answers.length < players.length}
                    onClick={() => hostAction("nz_reveal_answer")}
                  >
                    Показать правильный ответ
                  </button>
                </section>
              )}

              {isRevealed && (
                <section className="question-panel center">
                  <div className="explanation">
                    ✨ {question?.explanation}
                  </div>
                  <button
                    className="btn btn-gold"
                    disabled={busy}
                    onClick={() => hostAction("nz_next_question")}
                  >
                    Следующий вопрос →
                  </button>
                </section>
              )}
            </>
          )}

          <section className="panel leaderboard">
            <div className="panel-title">
              <Trophy size={18} /> ТЕКУЩИЙ РЕЙТИНГ
            </div>
            {leaderboard.map((p, i) => (
              <div className="score-row" key={p.name}>
                <span>{["🥇", "🥈", "🥉", "⭐", "🎄", "❄️"][i]}</span>
                <b>{p.name}</b>
                <strong>{p.score || 0}</strong>
              </div>
            ))}
          </section>
        </main>
      )}

      {page === "player" && (
        <main className="player-view">
          <div className="player-top">
            <span className="eyebrow">НОВОГОДНИЙ ЗАМЕС</span>
            <button className="icon-btn" onClick={leave}>
              <ArrowLeft size={18} />
            </button>
          </div>

          <div className="player-greeting">
            <div className="player-avatar">🎄</div>
            <h2>Привет, {playerName}!</h2>
            <p>
              Комната <b>{roomCode}</b> · Твой счёт:{" "}
              <b>{players.find(p => p.is_me)?.score || 0}</b>
            </p>
          </div>

          {room?.status === "lobby" && (
            <div className="question-panel center">
              <div className="pulse-dot" />
              <h3>Ты в игре!</h3>
              <p>Ждём, пока ведущий начнёт новогоднюю битву.</p>
              <div className="waiting-players">
                {players.map(p => <span key={p.name}>{p.name}</span>)}
              </div>
            </div>
          )}

          {room?.status === "playing" && question && !isRevealed && (
            <div className="question-panel">
              <div className="question-meta">
                <span>{question.round}</span>
                <span>{answered ? "ОТВЕТ ПРИНЯТ" : "ТВОЙ ВЫБОР"}</span>
              </div>
              <h3>{question.text}</h3>
              {playerAnswers}
              {answered && (
                <div className="waiting-note">
                  <Sparkles size={16} /> Ответ сохранён. Ждём раскрытия.
                </div>
              )}
            </div>
          )}

          {room?.status === "playing" && question && isRevealed && (
            <div className="question-panel center">
              <div className="result-stamp">
                {myAnswer?.is_correct ? "🎉 ПРАВИЛЬНО!" : "✨ ОТВЕТ РАСКРЫТ"}
              </div>
              <h3>{question.text}</h3>
              <div className="correct-answer">
                {question.options[question.answer_index]}
              </div>
              <p>{question.explanation}</p>
              <div className="score-earned">
                {myAnswer?.is_correct
                  ? `+${question.points} балл(а)`
                  : "В следующий раз повезёт!"}
              </div>
              <div className="waiting-note">
                Ждём следующего вопроса от ведущего…
              </div>
            </div>
          )}

          <section className="panel leaderboard">
            <div className="panel-title">
              <Trophy size={18} /> ТЕКУЩИЙ РЕЙТИНГ
            </div>
            {leaderboard.map((p, i) => (
              <div className="score-row" key={p.name}>
                <span>{["🥇", "🥈", "🥉", "⭐", "🎄", "❄️"][i]}</span>
                <b>{p.name}</b>
                <strong>{p.score || 0}</strong>
              </div>
            ))}
          </section>
        </main>
      )}

      {page === "result" && (
        <main className="hero result-page">
          <div className="eyebrow">
            <Trophy size={16} /> ИГРА ОКОНЧЕНА
          </div>
          <h1>ВОТ ЭТО<br /><em>ЗАМЕС!</em></h1>
          <div className="winner-card">
            <Crown size={32} />
            <small>ПОБЕДИТЕЛЬ</small>
            <h2>{leaderboard[0]?.name || "Определяется…"}</h2>
            <strong>{leaderboard[0]?.score || 0} баллов</strong>
          </div>
          <div className="panel leaderboard">
            {leaderboard.map((p, i) => (
              <div className="score-row" key={p.name}>
                <span>{["🥇", "🥈", "🥉", "⭐", "🎄", "❄️"][i]}</span>
                <b>{p.name}</b>
                <strong>{p.score || 0}</strong>
              </div>
            ))}
          </div>
          <button className="btn btn-outline" onClick={leave}>
            На главную
          </button>
        </main>
      )}

      {notice && (
        <div className="toast" onClick={() => setNotice("")}>
          {notice}
        </div>
      )}

      {configError && <div className="toast error">{configError}</div>}

      {!connected && (
        <div className="setup-warning">
          Демо-интерфейс: подключите Supabase по инструкции в README.
        </div>
      )}

      <footer> ДЛЯ САМОГО ТЁПЛОГО НОВОГО ГОДА</footer>
    </div>
  );
}
