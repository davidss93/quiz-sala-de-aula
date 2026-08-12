// server.js
// Servidor do jogo de perguntas em tempo real (estilo Kahoot) para sala de aula.
// Estado 100% em memória (sem banco de dados) — pensado para partidas curtas e até 50 jogadores.

const express = require('express');
const http = require('http');
const path = require('path');
const fs = require('fs');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PUBLIC_DIR = path.join(__dirname, 'public');
app.use(express.static(PUBLIC_DIR));

app.get('/host', (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'host.html')));
app.get('/', (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'index.html')));

// ------------------------------------------------------------------
// Configurações gerais
// ------------------------------------------------------------------
const MAX_PLAYERS = 50;
const MIN_SCORE_RATIO = 0.5; // pontuação mínima ao acertar (mesmo respondendo no último instante)

// 4 opções fixas: forma + cor. O aluno só vê forma/cor, nunca o texto da alternativa.
const OPTION_STYLES = [
  { shape: 'triangle', color: '#F4442E', label: 'Triângulo Coral' },
  { shape: 'diamond', color: '#1368CE', label: 'Losango Cobalto' },
  { shape: 'circle', color: '#E6A817', label: 'Círculo Âmbar' },
  { shape: 'square', color: '#1E9E5A', label: 'Quadrado Jade' },
];

// Banco de perguntas: carregado de data/questions.json (fora de /public, para
// que os alunos nunca consigam baixar o arquivo e ver as respostas certas).
// Edite data/questions.json para adicionar, remover ou trocar perguntas —
// não é necessário mexer neste arquivo nem reiniciar o código-fonte.
const QUESTIONS_PATH = path.join(__dirname, 'data', 'questions.json');
const FALLBACK_QUESTIONS = [
  {
    id: 1,
    question: 'Qual é a capital do Brasil?',
    options: ['São Paulo', 'Rio de Janeiro', 'Brasília', 'Salvador'],
    correct: 2,
    timeLimit: 20,
  },
];

function loadQuestions() {
  try {
    const raw = fs.readFileSync(QUESTIONS_PATH, 'utf-8');
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) throw new Error('Arquivo vazio ou inválido.');

    parsed.forEach((q, i) => {
      if (typeof q.question !== 'string' || !q.question.trim()) {
        throw new Error(`Pergunta #${i + 1}: campo "question" ausente ou vazio.`);
      }
      if (!Array.isArray(q.options) || q.options.length !== 4) {
        throw new Error(`Pergunta #${i + 1} ("${q.question}"): precisa ter exatamente 4 "options".`);
      }
      if (!Number.isInteger(q.correct) || q.correct < 0 || q.correct > 3) {
        throw new Error(`Pergunta #${i + 1} ("${q.question}"): "correct" precisa ser um índice de 0 a 3.`);
      }
      if (!Number.isFinite(q.timeLimit) || q.timeLimit <= 0) {
        throw new Error(`Pergunta #${i + 1} ("${q.question}"): "timeLimit" precisa ser um número positivo.`);
      }
    });

    console.log(`✔ ${parsed.length} perguntas carregadas de data/questions.json`);
    return parsed;
  } catch (err) {
    console.error(`✘ Erro ao carregar data/questions.json (${err.message})`);
    console.error('  Usando um pequeno banco de perguntas de emergência até o arquivo ser corrigido.');
    return FALLBACK_QUESTIONS;
  }
}

const QUESTIONS = loadQuestions();

// ------------------------------------------------------------------
// Estado das salas (tudo em memória)
// ------------------------------------------------------------------
// rooms[pin] = {
//   pin, hostSocketId, state: 'lobby'|'question'|'results'|'ended',
//   questions, currentIndex, players: Map(playerId -> {name, score, socketId, connected}),
//   currentAnswers: Map(playerId -> {optionIndex, answeredAt}),
//   questionStartedAt, questionTimer
// }
const rooms = new Map();

function generatePin() {
  let pin;
  do {
    pin = String(Math.floor(100000 + Math.random() * 900000)).slice(0, 6);
  } while (rooms.has(pin));
  return pin;
}

function makePlayerId() {
  return 'p_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

function publicPlayerList(room) {
  return Array.from(room.players.values())
    .filter((p) => p.connected)
    .map((p) => ({ id: p.id, name: p.name, score: p.score }));
}

function leaderboard(room, top = 5) {
  return Array.from(room.players.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, top)
    .map((p) => ({ id: p.id, name: p.name, score: p.score }));
}

function fullPodium(room) {
  return Array.from(room.players.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map((p) => ({ id: p.id, name: p.name, score: p.score }));
}

function calculateScore(correct, msLeft, timeLimitSec) {
  if (!correct) return 0;
  const timeLimitMs = timeLimitSec * 1000;
  const ratio = Math.max(0, Math.min(1, msLeft / timeLimitMs));
  // Base garantida de 50% dos pontos + até 50% de bônus por velocidade.
  return Math.round(1000 * (MIN_SCORE_RATIO + (1 - MIN_SCORE_RATIO) * ratio));
}

function clearRoomTimer(room) {
  if (room.questionTimer) {
    clearTimeout(room.questionTimer);
    room.questionTimer = null;
  }
}

function emitToHost(room, event, payload) {
  if (room.hostSocketId) io.to(room.hostSocketId).emit(event, payload);
}

function startQuestion(room) {
  const q = room.questions[room.currentIndex];
  if (!q) {
    endGame(room);
    return;
  }
  room.state = 'question';
  room.currentAnswers = new Map();
  room.questionStartedAt = Date.now();

  // Host recebe a pergunta completa (texto + opções) para projetar.
  emitToHost(room, 'host:question-started', {
    questionNumber: room.currentIndex + 1,
    total: room.questions.length,
    question: q.question,
    options: q.options,
    optionStyles: OPTION_STYLES,
    timeLimit: q.timeLimit,
  });

  // Alunos recebem só o necessário para exibir 4 botões coloridos, sem texto.
  io.to(room.pin).emit('player:question-started', {
    questionNumber: room.currentIndex + 1,
    total: room.questions.length,
    timeLimit: q.timeLimit,
    optionStyles: OPTION_STYLES,
  });

  clearRoomTimer(room);
  room.questionTimer = setTimeout(() => finishQuestion(room), q.timeLimit * 1000 + 300);
}

function finishQuestion(room) {
  if (room.state !== 'question') return;
  clearRoomTimer(room);
  room.state = 'results';

  const q = room.questions[room.currentIndex];
  const counts = [0, 0, 0, 0];

  for (const [playerId, ans] of room.currentAnswers.entries()) {
    const player = room.players.get(playerId);
    if (!player) continue;
    counts[ans.optionIndex] = (counts[ans.optionIndex] || 0) + 1;
    const correct = ans.optionIndex === q.correct;
    const msLeft = q.timeLimit * 1000 - (ans.answeredAt - room.questionStartedAt);
    const points = calculateScore(correct, msLeft, q.timeLimit);
    player.score += points;

    if (player.socketId) {
      io.to(player.socketId).emit('player:answer-result', {
        correct,
        points,
        totalScore: player.score,
      });
    }
  }

  // Quem não respondeu recebe feedback de 0 pontos.
  for (const player of room.players.values()) {
    if (!player.connected) continue;
    if (!room.currentAnswers.has(player.id) && player.socketId) {
      io.to(player.socketId).emit('player:answer-result', {
        correct: false,
        points: 0,
        totalScore: player.score,
        noAnswer: true,
      });
    }
  }

  emitToHost(room, 'host:question-ended', {
    counts,
    optionStyles: OPTION_STYLES,
    correctIndex: q.correct,
    correctText: q.options[q.correct],
    totalAnswered: room.currentAnswers.size,
    totalPlayers: Array.from(room.players.values()).filter((p) => p.connected).length,
    leaderboard: leaderboard(room, 5),
    isLastQuestion: room.currentIndex === room.questions.length - 1,
  });
}

function endGame(room) {
  clearRoomTimer(room);
  room.state = 'ended';
  const podium = fullPodium(room);
  emitToHost(room, 'host:game-ended', { podium });
  io.to(room.pin).emit('player:game-ended', {
    podium,
    players: Array.from(room.players.values())
      .sort((a, b) => b.score - a.score)
      .map((p, idx) => ({ id: p.id, name: p.name, score: p.score, rank: idx + 1 })),
  });
}

// ------------------------------------------------------------------
// Socket.io
// ------------------------------------------------------------------
io.on('connection', (socket) => {
  // ---------- HOST ----------
  socket.on('host:create-room', (_payload, cb) => {
    const pin = generatePin();
    const room = {
      pin,
      hostSocketId: socket.id,
      state: 'lobby',
      questions: QUESTIONS,
      currentIndex: -1,
      players: new Map(),
      currentAnswers: new Map(),
      questionStartedAt: null,
      questionTimer: null,
    };
    rooms.set(pin, room);
    socket.join(pin);
    socket.data.role = 'host';
    socket.data.pin = pin;
    cb && cb({ ok: true, pin, maxPlayers: MAX_PLAYERS, totalQuestions: QUESTIONS.length });
  });

  socket.on('host:start-game', () => {
    const room = rooms.get(socket.data.pin);
    if (!room || room.hostSocketId !== socket.id) return;
    room.currentIndex = 0;
    io.to(room.pin).emit('player:game-started');
    startQuestion(room);
  });

  socket.on('host:next-question', () => {
    const room = rooms.get(socket.data.pin);
    if (!room || room.hostSocketId !== socket.id) return;
    room.currentIndex += 1;
    if (room.currentIndex >= room.questions.length) {
      endGame(room);
    } else {
      startQuestion(room);
    }
  });

  socket.on('host:end-game', () => {
    const room = rooms.get(socket.data.pin);
    if (!room || room.hostSocketId !== socket.id) return;
    endGame(room);
  });

  // ---------- PLAYER ----------
  socket.on('player:join', ({ pin, name }, cb) => {
    pin = String(pin || '').trim();
    name = String(name || '').trim().slice(0, 20);
    const room = rooms.get(pin);

    if (!room) return cb && cb({ ok: false, error: 'Sala não encontrada. Confira o PIN.' });
    if (room.state !== 'lobby') return cb && cb({ ok: false, error: 'A partida já começou.' });
    if (!name) return cb && cb({ ok: false, error: 'Digite um nome.' });

    const activeCount = Array.from(room.players.values()).filter((p) => p.connected).length;
    if (activeCount >= MAX_PLAYERS) {
      return cb && cb({ ok: false, error: 'Sala cheia (limite de 50 jogadores).' });
    }
    const nameTaken = Array.from(room.players.values()).some(
      (p) => p.connected && p.name.toLowerCase() === name.toLowerCase()
    );
    if (nameTaken) return cb && cb({ ok: false, error: 'Esse nome já está em uso na sala.' });

    const playerId = makePlayerId();
    room.players.set(playerId, { id: playerId, name, score: 0, socketId: socket.id, connected: true });

    socket.join(pin);
    socket.data.role = 'player';
    socket.data.pin = pin;
    socket.data.playerId = playerId;

    emitToHost(room, 'host:player-joined', { players: publicPlayerList(room), maxPlayers: MAX_PLAYERS });
    cb && cb({ ok: true, playerId, pin });
  });

  socket.on('player:rejoin', ({ pin, playerId }, cb) => {
    const room = rooms.get(pin);
    if (!room || !room.players.has(playerId)) {
      return cb && cb({ ok: false, error: 'Não foi possível reconectar. Entre novamente.' });
    }
    const player = room.players.get(playerId);
    player.connected = true;
    player.socketId = socket.id;

    socket.join(pin);
    socket.data.role = 'player';
    socket.data.pin = pin;
    socket.data.playerId = playerId;

    emitToHost(room, 'host:player-joined', { players: publicPlayerList(room), maxPlayers: MAX_PLAYERS });

    cb && cb({
      ok: true,
      playerId,
      pin,
      name: player.name,
      score: player.score,
      state: room.state,
      questionNumber: room.currentIndex + 1,
      total: room.questions.length,
      optionStyles: OPTION_STYLES,
      timeLimit: room.state === 'question' ? room.questions[room.currentIndex]?.timeLimit : null,
    });
  });

  socket.on('player:answer', ({ optionIndex }) => {
    const room = rooms.get(socket.data.pin);
    if (!room || room.state !== 'question') return;
    const playerId = socket.data.playerId;
    if (!playerId || !room.players.get(playerId)?.connected) return;
    if (room.currentAnswers.has(playerId)) return; // já respondeu
    if (typeof optionIndex !== 'number' || optionIndex < 0 || optionIndex > 3) return;

    room.currentAnswers.set(playerId, { optionIndex, answeredAt: Date.now() });
    socket.emit('player:answer-ack');
    emitToHost(room, 'host:answer-received', {
      totalAnswered: room.currentAnswers.size,
      totalPlayers: Array.from(room.players.values()).filter((p) => p.connected).length,
    });
  });

  // ---------- DESCONEXÃO ----------
  socket.on('disconnect', () => {
    const { role, pin, playerId } = socket.data || {};
    const room = rooms.get(pin);
    if (!room) return;

    if (role === 'host') {
      // Professor caiu: avisa alunos e mantém a sala viva por um tempo curto
      // para permitir reconexão do host (ex.: F5 no navegador do projetor).
      io.to(pin).emit('player:host-disconnected');
      setTimeout(() => {
        if (rooms.get(pin)?.hostSocketId === socket.id) {
          rooms.delete(pin);
        }
      }, 2 * 60 * 1000);
    } else if (role === 'player' && playerId && room.players.has(playerId)) {
      const player = room.players.get(playerId);
      player.connected = false;
      emitToHost(room, 'host:player-left', { players: publicPlayerList(room), maxPlayers: MAX_PLAYERS });
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Servidor rodando em http://localhost:${PORT}`);
  console.log(`Painel do professor: http://localhost:${PORT}/host`);
});
