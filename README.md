# Quiz de Sala de Aula (estilo Kahoot)

Jogo de perguntas e respostas em tempo real, feito com Node.js + Express + Socket.io.
Estado 100% em memória — sem banco de dados. Suporta até 50 jogadores por sala.

## Capturas de tela

| Tela do professor (projetor) | Tela do aluno (celular) |
|---|---|
| ![Tela de pergunta no painel do professor, com enunciado, alternativas e cronômetro](screenshots/pergunta-professor.png) | ![Tela de resposta do aluno, com apenas 4 botões coloridos sem texto](screenshots/pergunta-aluno.png) |

## Como rodar

```bash
npm install
npm start
```

O servidor sobe em `http://localhost:3000`.

- **Professor (projetor):** abra `http://localhost:3000/host`
- **Alunos (celular/notebook):** abram `http://localhost:3000` e digitem o PIN mostrado no projetor

> Para usar em sala de aula com celulares dos alunos, o computador do professor e os celulares
> precisam estar na mesma rede Wi-Fi. Troque `localhost` pelo IP local do computador
> (ex.: `http://192.168.0.10:3000`) ao passar o endereço para a turma.

## Estrutura do projeto

```
quiz-kahoot/
├── server.js          # Servidor Express + Socket.io, estado das salas em memória
├── package.json
├── data/
│   └── questions.json  # Banco de perguntas (fora de /public — alunos não têm acesso ao arquivo)
└── public/
    ├── index.html      # Tela do aluno (entrar, aguardar, responder, feedback)
    ├── host.html        # Painel do professor (criar sala, controlar partida)
    ├── style.css        # Identidade visual compartilhada (tema "quadro-negro")
    ├── shapes.js         # Ícones SVG das 4 formas (triângulo/losango/círculo/quadrado)
    ├── client.js          # Lógica do aluno
    └── host.js             # Lógica do professor
```

## Como funciona o jogo

1. O professor clica em **Criar sala** e projeta o PIN de 6 dígitos.
2. Os alunos acessam a página inicial, digitam o PIN e um nome, e caem no lobby
   ("Aguardando o professor iniciar a partida…").
3. O professor clica em **Iniciar jogo**. A cada pergunta:
   - O **professor** vê o enunciado, as 4 alternativas com texto e o cronômetro.
   - O **aluno** vê apenas 4 botões grandes coloridos (triângulo vermelho, losango azul,
     círculo amarelo, quadrado verde) — sem texto — e toca no que corresponde à alternativa
     certa mostrada no telão.
4. Quando o tempo acaba (ou quando o professor avança), o servidor calcula os pontos e mostra:
   - Para o professor: gráfico de barras com a distribuição das respostas, a alternativa
     correta e o Top 5 do momento.
   - Para o aluno: se acertou ou errou, quantos pontos ganhou e sua pontuação total.
5. Ao final da última pergunta, professor e alunos veem o **pódio** com os 3 primeiros colocados.

## Pontuação

- Resposta certa: pontuação entre **500 e 1000 pontos**, dependendo da velocidade
  (quanto mais rápido responder, mais próximo de 1000).
- Resposta errada ou não respondida: **0 pontos**.

A fórmula está em `calculateScore()` dentro de `server.js` e pode ser ajustada livremente.

## Perguntas

As perguntas ficam em `data/questions.json` — um arquivo separado do código, para poder editar
sem mexer em `server.js`. Vem com **32 perguntas de História (5º ao 8º ano)**, cobrindo
Pré-História, Antiguidade (Egito, Mesopotâmia, Grécia, Roma), Idade Média, Grandes Navegações e
Brasil (Colônia, Independência, Império e República).

Cada pergunta segue este formato:

```json
{
  "id": 33,
  "question": "Sua pergunta nova aqui?",
  "options": ["Opção A", "Opção B", "Opção C", "Opção D"],
  "correct": 0,
  "timeLimit": 20
}
```

- `correct` é o **índice** da opção certa (0 = primeira, 1 = segunda, 2 = terceira, 3 = quarta) —
  não o texto da resposta.
- `id` só precisa ser único (não afeta a lógica do jogo).
- `timeLimit` é o tempo em segundos, pode variar pergunta a pergunta.
- **Não precisa reiniciar** o código-fonte: basta salvar o `.json` e reiniciar o servidor
  (`Ctrl+C` e `npm start` de novo) para carregar as perguntas atualizadas.

O servidor valida o arquivo ao iniciar (confere se cada pergunta tem 4 opções, um índice
`correct` válido de 0 a 3 e um `timeLimit` positivo). Se algo estiver errado, ele avisa no
terminal **exatamente qual pergunta e qual campo** tem problema, e sobe com um banco de
emergência de 1 pergunta até o arquivo ser corrigido — assim uma vírgula esquecida não derruba
a aula inteira.

Quer trocar de matéria (Geografia, Matemática, Ciências...)? É só substituir o conteúdo de
`data/questions.json` seguindo o mesmo formato — ou manter vários arquivos prontos (ex.:
`questions-historia.json`, `questions-geografia.json`) e trocar o nome do arquivo lido em
`QUESTIONS_PATH`, dentro de `server.js`.

## Reconexão

- **Aluno:** o navegador guarda `pin` + `playerId` em `sessionStorage`. Se a aba recarregar ou a
  conexão cair momentaneamente, o cliente tenta reentrar automaticamente na mesma sala mantendo
  nome e pontuação.
- **Professor:** se o painel cair, a sala continua viva por 2 minutos aguardando reconexão antes
  de ser encerrada.

## Limitações conhecidas (aceitáveis para uso em sala de aula)

- Estado em memória: reiniciar o servidor apaga todas as salas ativas.
- Um processo Node único (sem cluster/Redis) — adequado para dezenas de jogadores, não para
  milhares.
- Sem persistência de histórico de partidas.