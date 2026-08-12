// client.js — lógica da tela do aluno
const socket = io();

const screens = {
  join: document.getElementById('screen-join'),
  waiting: document.getElementById('screen-waiting'),
  question: document.getElementById('screen-question'),
  answered: document.getElementById('screen-answered'),
  feedback: document.getElementById('screen-feedback'),
  end: document.getElementById('screen-end'),
  disconnected: document.getElementById('screen-disconnected'),
};

function showScreen(name) {
  Object.values(screens).forEach((el) => el.classList.add('hidden'));
  screens[name].classList.remove('hidden');
}

let session = JSON.parse(sessionStorage.getItem('quizSession') || 'null');
let countdownInterval = null;

// ---------- Entrar na sala ----------
const inputPin = document.getElementById('input-pin');
const inputName = document.getElementById('input-name');
const btnJoin = document.getElementById('btn-join');
const joinError = document.getElementById('join-error');

inputPin.addEventListener('input', () => {
  inputPin.value = inputPin.value.replace(/\D/g, '').slice(0, 6);
});

function attemptJoin() {
  const pin = inputPin.value.trim();
  const name = inputName.value.trim();
  joinError.textContent = '';

  if (!pin || pin.length < 4) return (joinError.textContent = 'Digite um PIN válido.');
  if (!name) return (joinError.textContent = 'Digite seu nome.');

  btnJoin.disabled = true;
  socket.emit('player:join', { pin, name }, (res) => {
    btnJoin.disabled = false;
    if (!res.ok) {
      joinError.textContent = res.error;
      return;
    }
    session = { pin: res.pin, playerId: res.playerId, name };
    sessionStorage.setItem('quizSession', JSON.stringify(session));
    document.getElementById('waiting-name-msg').textContent = `Entrou como "${name}"`;
    showScreen('waiting');
  });
}

btnJoin.addEventListener('click', attemptJoin);
inputName.addEventListener('keydown', (e) => { if (e.key === 'Enter') attemptJoin(); });

// ---------- Reconexão automática ----------
socket.on('connect', () => {
  if (screens.disconnected.classList.contains('hidden') === false) {
    // estava desconectado, volta para espera até resposta do rejoin
  }
  if (session && session.pin && session.playerId) {
    socket.emit('player:rejoin', { pin: session.pin, playerId: session.playerId }, (res) => {
      if (!res.ok) {
        sessionStorage.removeItem('quizSession');
        session = null;
        showScreen('join');
        return;
      }
      if (res.state === 'lobby') {
        document.getElementById('waiting-name-msg').textContent = `Entrou como "${res.name}"`;
        showScreen('waiting');
      } else if (res.state === 'question') {
        beginQuestionUI(res.timeLimit, res.questionNumber, res.total, res.optionStyles);
      } else if (res.state === 'results' || res.state === 'ended') {
        showScreen('waiting');
      }
    });
  }
});

socket.io.on('reconnect_attempt', () => {
  showScreen('disconnected');
});

socket.on('disconnect', () => {
  if (session) showScreen('disconnected');
});

// ---------- Jogo iniciado ----------
socket.on('player:game-started', () => {
  showScreen('waiting');
});

socket.on('player:host-disconnected', () => {
  document.getElementById('waiting-name-msg').textContent = 'O professor perdeu a conexão. Aguarde…';
  showScreen('waiting');
});

// ---------- Pergunta ----------
const answerGrid = document.getElementById('answer-grid');
let currentOptionStyles = [];
let hasAnsweredThisRound = false;

function buildAnswerButtons(optionStyles) {
  currentOptionStyles = optionStyles;
  const buttons = answerGrid.querySelectorAll('.answer-btn');
  buttons.forEach((btn, i) => {
    btn.innerHTML = shapeSVG(optionStyles[i].shape, 40);
    btn.disabled = false;
  });
}

function beginQuestionUI(timeLimit, questionNumber, total, optionStyles) {
  hasAnsweredThisRound = false;
  buildAnswerButtons(optionStyles);
  document.getElementById('q-progress').textContent = `Pergunta ${questionNumber} de ${total}`;
  startCountdown(timeLimit);
  showScreen('question');
}

socket.on('player:question-started', ({ timeLimit, questionNumber, total, optionStyles }) => {
  beginQuestionUI(timeLimit, questionNumber, total, optionStyles);
});

function startCountdown(seconds) {
  const el = document.getElementById('q-timer');
  let remaining = seconds;
  el.textContent = remaining;
  el.classList.remove('low');
  clearInterval(countdownInterval);
  countdownInterval = setInterval(() => {
    remaining -= 1;
    el.textContent = Math.max(remaining, 0);
    if (remaining <= 5) el.classList.add('low');
    if (remaining <= 0) clearInterval(countdownInterval);
  }, 1000);
}

answerGrid.addEventListener('click', (e) => {
  const btn = e.target.closest('.answer-btn');
  if (!btn || hasAnsweredThisRound) return;
  const optionIndex = Number(btn.dataset.opt);
  hasAnsweredThisRound = true;
  answerGrid.querySelectorAll('.answer-btn').forEach((b) => (b.disabled = true));
  socket.emit('player:answer', { optionIndex });
  showScreen('answered');
});

// ---------- Feedback ----------
socket.on('player:answer-result', ({ correct, points, totalScore, noAnswer }) => {
  const box = document.getElementById('feedback-box');
  const title = document.getElementById('feedback-title');
  const pointsEl = document.getElementById('feedback-points');
  const totalEl = document.getElementById('feedback-total');

  box.classList.remove('correct', 'wrong');
  if (noAnswer) {
    box.classList.add('wrong');
    title.textContent = 'Tempo esgotado';
  } else if (correct) {
    box.classList.add('correct');
    title.textContent = 'Você acertou! ✅';
  } else {
    box.classList.add('wrong');
    title.textContent = 'Você errou ❌';
  }
  pointsEl.textContent = `+${points} pontos`;
  totalEl.textContent = `Pontuação total: ${totalScore}`;
  showScreen('feedback');
});

// ---------- Fim de jogo ----------
socket.on('player:game-ended', ({ players }) => {
  clearInterval(countdownInterval);
  const me = players.find((p) => p.id === session?.playerId);
  document.getElementById('end-rank').textContent = me ? `Você ficou em ${me.rank}º lugar` : 'Partida encerrada';
  document.getElementById('end-score').textContent = me ? `Pontuação final: ${me.score}` : '';
  sessionStorage.removeItem('quizSession');
  showScreen('end');
});

// Estado inicial
if (session) {
  showScreen('waiting');
} else {
  showScreen('join');
}
