const texasholdem = {
    suits: ['♠', '♥', '♦', '♣'],
    values: ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'],
    tour: null, level: 1,
    players: [], communityCards: [], log: [],
    dealer: -1, turn: -1, street: 0, running: false, bb: 0, currentBet: 0, minRaise: 0,

    stack(p) { return p.isHero && !this.tour ? Math.floor(app.balance) : p.stack; },
    pot() { return this.players.reduce((s, p) => s + p.total, 0); },
    give(p, n) { if (p.isHero && !this.tour) app.updateBalance(n); else p.stack += n; },

    pay(p, amount) {
        const n = Math.min(amount, this.stack(p));
        this.give(p, -n);
        p.bet += n;
        p.total += n;
        if (this.stack(p) === 0) p.allIn = true;
        return n;
    },

deal() {
        if (this.running) return;
        const val = id => document.getElementById('th-' + id).value;
        const seats = Number(val('seats')) || 6;
        const buy = Number(val('mode')) || 0; // 0 = mesa de efectivo
        this.level = Number(val('level'));
        const bot = (i, stack) => ({ name: `Bot ${i}`, stack, isHero: false });
        const hero = { name: 'Tú', stack: buy, isHero: true };
        let bb;
        if (buy) {
            if (!this.tour || this.tour.over || this.tour.buy !== buy) {
                const field = Math.max(seats, Number(val('field')) || 27);
                const all = [hero, ...Array.from({ length: field - 1 }, (_, i) => bot(i + 1, buy))];
                this.tour = { buy, seats, field, hands: 0, table: all.slice(0, seats), others: [], over: false };
                for (let i = seats; i < field; i += seats) this.tour.others.push(all.slice(i, i + seats));
                this.dealer = -1;
            }
            const t = this.tour;
            // 100 ciegas al empezar; suben cada 8 manos
            const mults = [1, 1.5, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64, 96, 128];
            bb = Math.round(t.buy / 100 * mults[Math.min(Math.floor(t.hands / 8), mults.length - 1)]);
            this.players = t.table;
        } else {
            bb = Number(document.getElementById('texasholdem-bet').value);
            if (!Number.isInteger(bb) || bb < 2 || bb > app.balance) {
                return this.showMessage("La ciega grande debe ser un entero desde $2 y no superar tu saldo.", "var(--accent-red)");
            }
            if (this.tour || this.players.length !== seats) {
                this.tour = null;
                this.players = [hero, ...Array.from({ length: seats - 1 }, (_, i) => bot(i + 1, bb * 100))];
            }
            this.players.forEach(p => { if (!p.isHero && p.stack < bb) p.stack = bb * 100; });
        }
        this.bb = bb;
        this.buildDeck();
        this.shuffle();
        this.players.forEach(p => Object.assign(p, { cards: [this.deck.pop(), this.deck.pop()], bet: 0, total: 0,
            folded: false, allIn: false, acted: false, status: '', shown: false }));
        this.running = true;
        this.communityCards = [];
        this.log = [];
        this.street = 0;
        const n = this.players.length;
        this.dealer = (this.dealer + 1) % n;
        this.sb = n === 2 ? this.dealer : (this.dealer + 1) % n;
        this.big = (this.sb + 1) % n;
        this.currentBet = bb;
        this.minRaise = bb;
        this.blind(this.sb, Math.floor(bb / 2), "ciega pequeña");
        this.blind(this.big, bb, "ciega grande");
        document.getElementById('th-show').innerHTML = '';
        document.getElementById('texasholdem-ante-area').classList.add('hidden');
        document.getElementById('texasholdem-action-area').classList.remove('hidden');
        this.next(this.big);
    },

    blind(i, amount, label) {
        const p = this.players[i];
        const paid = this.pay(p, amount);
        p.status = label;
        this.note(`${p.name} pone la ${label}: $${paid}`);
    },

    note(text) { this.log.push(text); },

    next(from) {
        const alive = this.players.filter(p => !p.folded);
        if (alive.length === 1) return this.finish();
        const able = alive.filter(p => !p.allIn);
        const loneDone = able.length === 1 && able[0].bet >= this.currentBet;
        const n = this.players.length;
        for (let k = 1; k <= n && !loneDone; k++) {
            const i = (from + k) % n, p = this.players[i];
            if (p.folded || p.allIn || (p.acted && p.bet >= this.currentBet)) continue;
            this.turn = i;
            this.updateUI();
            if (p.isHero) {
                this.startClock();
                const due = this.currentBet - p.bet;
                this.showMessage(due > 0 ? `Tu turno: igualar cuesta $${Math.min(due, this.stack(p))}.` : "Tu turno: puedes pasar o apostar.", "white");
            } else {
                this.showMessage(`Turno de ${p.name}...`, "white");
                setTimeout(() => this.botAct(i), 700);
            }
            return;
        }
        this.turn = -1;
        this.updateUI();
        setTimeout(() => this.nextStreet(), 900);
    },

    nextStreet() {
        if (this.street === 3) return this.finish();
        this.street++;
        this.deck.pop(); // carta quemada
        const count = this.street === 1 ? 3 : 1;
        for (let i = 0; i < count; i++) this.communityCards.push(this.deck.pop());
        this.players.forEach(p => { p.bet = 0; p.acted = false; if (!p.folded && !p.allIn) p.status = ''; });
        this.currentBet = 0;
        this.minRaise = this.bb;
        this.note(`--- ${['', 'Flop', 'Turn', 'River'][this.street]} ---`);
        this.next(this.dealer);
    },

    act(i, type, amount = 0) {
        const p = this.players[i];
        if (p.isHero) this.stopClock();
        const due = this.currentBet - p.bet;
        if (type === 'fold') {
            p.folded = true;
            p.status = "Fold";
        } else if (type === 'call') {
            const paid = this.pay(p, due);
            p.status = p.allIn ? "All-In" : due > 0 ? `Iguala $${paid}` : "Pasa";
        } else {
            this.pay(p, due + amount);
            const inc = p.bet - this.currentBet;
            if (inc >= this.minRaise) { // solo una subida completa reabre la acción
                this.minRaise = inc;
                this.players.forEach(o => o.acted = false);
            }
            p.status = p.allIn ? "All-In" : this.currentBet ? `Sube a $${p.bet}` : `Apuesta $${p.bet}`;
            this.currentBet = Math.max(this.currentBet, p.bet);
        }
        p.acted = true;
        this.turn = -1;
        this.note(`${p.name}: ${p.status}`);
        this.next(i);
    },

botAct(i) {
        const p = this.players[i];
        const due = this.currentBet - p.bet;
        const canRaise = !p.acted && this.stack(p) > due;
        const size = Math.max(this.minRaise, Math.floor(this.pot() * (this.level === 2 ? 0.75 : 0.5)));
        let raise, fold;
        if (this.level === 0) { // Fácil: casi siempre iguala
            raise = rng() < 0.05;
            fold = rng() < 0.15;
        } else if (this.level === 1) { // Medio: mira la fuerza de su mano
            const [a, b] = p.cards;
            const power = this.street === 0
                ? (a.weight === b.weight || a.weight + b.weight >= 25 ? 2 : a.weight + b.weight >= 19 ? 1 : 0)
                : Math.min(2, Math.floor(this.evaluate7(p.cards.concat(this.communityCards)).score / 759375));
            raise = rng() < [0.05, 0.12, 0.4][power];
            fold = rng() < [0.5, 0.15, 0.02][power];
        } else { // Difícil: calcula equidad y la compara con las probabilidades del bote
            const rivals = Math.min(3, this.players.filter(o => !o.folded).length - 1);
            const eq = this.equity(p, rivals);
            raise = eq > 1.5 / (rivals + 1) || rng() < 0.04;
            fold = eq < due / (this.pot() + due) + 0.03;
        }
        if (canRaise && raise) return this.act(i, 'raise', size);
        this.act(i, due > 0 && fold ? 'fold' : 'call');
    },

    equity(p, rivals) {
        const seen = new Set(p.cards.concat(this.communityCards).map(c => c.value + c.suit));
        const rest = [];
        this.suits.forEach(suit => this.values.forEach(value => {
            if (!seen.has(value + suit)) rest.push({ suit, value, weight: this.getWeight(value) });
        }));
        let wins = 0;
        for (let t = 0; t < 120; t++) {
            const deck = rest.slice();
            const draw = () => deck.splice(Math.floor(rng() * deck.length), 1)[0];
            const board = this.communityCards.slice();
            while (board.length < 5) board.push(draw());
            const mine = this.evaluate7(p.cards.concat(board)).score;
            let best = 0;
            for (let r = 0; r < rivals; r++) best = Math.max(best, this.evaluate7([draw(), draw(), ...board]).score);
            wins += mine > best ? 1 : mine === best ? 0.5 : 0;
        }
        return wins / 120;
    },

    startClock() {
        this.stopClock();
        let left = 20;
        const el = document.getElementById('th-clock');
        el.innerText = `⏱ ${left} s`;
        this.clock = setInterval(() => {
            el.innerText = `⏱ ${--left} s`;
            if (left <= 0) this.act(this.hero(), this.currentBet > this.players.find(p => p.isHero).bet ? 'fold' : 'call');
        }, 1000);
    },

    stopClock() {
        clearInterval(this.clock);
        document.getElementById('th-clock').innerText = '';
    },

    hero() { return this.players.findIndex(p => p.isHero); },
    myTurn() { return this.running && this.turn === this.hero(); },
    fold() { if (this.myTurn()) this.act(this.hero(), 'fold'); },
    checkCall() { if (this.myTurn()) this.act(this.hero(), 'call'); },

    raise(allIn = false) {
        if (!this.myTurn()) return;
        const p = this.players[this.hero()];
        const due = this.currentBet - p.bet;
        const max = this.stack(p) - due;
        if (allIn && max <= 0) return this.act(this.hero(), 'call');
        if (p.acted) return this.showMessage("Un All-In incompleto no reabre la subida: solo puedes igualar o retirarte.", "var(--accent-red)");
        const amount = allIn ? max : Number(document.getElementById('texasholdem-raise').value);
        if (!allIn && (!Number.isInteger(amount) || amount < this.minRaise || amount > max)) {
            return this.showMessage(max >= this.minRaise ? `Sube entre $${this.minRaise} y $${max}.` : "No te alcanza para la subida mínima. Iguala o ve All-In.", "var(--accent-red)");
        }
        this.act(this.hero(), 'raise', amount);
    },

    finish() {
        this.turn = -1;
        const alive = this.players.filter(p => !p.folded);
        const show = alive.length > 1;
        if (show) alive.forEach(p => {
            const res = this.evaluate7(p.cards.concat(this.communityCards));
            p.score = res.score;
            p.hand = res.handName;
        });
        const won = new Map();
        if (!show) {
            won.set(alive[0], this.pot());
            if (!alive[0].isHero && rng() < 0.15) alive[0].shown = true;
        } else {
            // Bote principal y botes paralelos según lo que puso cada uno
            let prev = 0, carry = 0;
            [...new Set(this.players.map(p => p.total))].sort((a, b) => a - b).forEach(level => {
                const amount = carry + this.players.reduce((s, p) => s + Math.min(p.total, level) - Math.min(p.total, prev), 0);
                prev = level;
                const eligible = alive.filter(p => p.total >= level);
                if (!eligible.length) { carry = amount; return; }
                carry = 0;
                const best = Math.max(...eligible.map(p => p.score));
                const order = this.players.map((_, k) => this.players[(this.dealer + k + 1) % this.players.length]);
                const winners = order.filter(p => eligible.includes(p) && p.score === best);
                winners.forEach((p, i) => {
                    const share = Math.floor(amount / winners.length) + (i < amount % winners.length ? 1 : 0);
                    won.set(p, (won.get(p) || 0) + share);
                });
            });
        }
        const lines = [...won].map(([p, n]) => `${p.name} recibe $${n}${show ? ` (${p.hand})` : ''}`);
        won.forEach((n, p) => this.give(p, n));
        lines.forEach(l => this.note(l));
        // Las manos ganadoras se muestran; las perdedoras se tiran
        if (show) won.forEach((_, p) => p.shown = true);
        this.running = false;
        this.updateUI();
        this.showMessage(lines.join(' · '), won.has(this.players[this.hero()]) ? "var(--accent-green)" : "var(--accent-red)");
        document.getElementById('texasholdem-ante-area').classList.remove('hidden');
        document.getElementById('texasholdem-action-area').classList.add('hidden');
        this.offerShow();
        if (this.tour) { this.afterHand(); document.getElementById('th-info').innerText = this.tourInfo(); }
    },

    offerShow() {
        const me = this.players[this.hero()];
        const box = document.getElementById('th-show');
        box.innerHTML = '';
        if (me.shown) return;
        [['Mostrar cartas', true], ['Tirar cartas', false]].forEach(([label, yes]) => {
            const b = document.createElement('button');
            b.className = 'action-btn';
            b.innerText = label;
            b.onclick = () => {
                this.note(yes ? `Muestras ${me.cards.map(c => c.value + c.suit).join(' ')}` : "Tiras tus cartas");
                box.innerHTML = '';
                document.getElementById('texasholdem-log').innerText = this.log.slice(-6).join('\n');
            };
            box.appendChild(b);
        });
    },

    // Las otras mesas juegan una mano (simulada, sin cartas) por cada mano tuya
    simulateTable(table) {
        if (table.length < 2) return;
        const pick = () => table[Math.floor(rng() * table.length)];
        const a = pick();
        let b = pick();
        while (b === a) b = pick();
        const allIn = rng() < 0.12;
        const amount = Math.min(a.stack, b.stack, allIn ? Infinity : Math.round(this.bb * (1 + rng() * 6)));
        const [w, l] = rng() < 0.5 ? [a, b] : [b, a];
        w.stack += amount;
        l.stack -= amount;
    },

    afterHand() {
        const t = this.tour;
        t.hands++;
        t.others.forEach(table => this.simulateTable(table));
        const me = t.table.find(p => p.isHero);
        const alive = [...t.table, ...t.others.flat()].filter(p => p.stack > 0);
        if (me.stack <= 0 || alive.length === 1) {
            t.over = true;
            this.showMessage(me.stack > 0 ? "¡Ganaste el torneo!" : `Eliminado en el puesto ${alive.length + 1} de ${t.field}.`, "var(--primary-color)");
            return;
        }
        // Quitar eliminados y equilibrar mesas
        let mine = t.table.filter(p => p.stack > 0);
        const pool = alive.filter(p => !mine.includes(p));
        const tables = Math.ceil(alive.length / t.seats);
        const size = Math.ceil(alive.length / tables);
        while (mine.length > size) pool.push(mine.splice(mine.findIndex(p => !p.isHero), 1)[0]);
        while (mine.length < size && pool.length) mine.push(pool.shift());
        t.others = Array.from({ length: tables - 1 }, () => []);
        pool.forEach((p, i) => t.others[i % (tables - 1)].push(p));
        t.table = mine;
    },

    tourInfo() {
        const t = this.tour;
        if (!t) return '';
        const alive = [...t.table, ...t.others.flat()].filter(p => p.stack > 0).sort((a, b) => b.stack - a.stack);
        const pos = alive.findIndex(p => p.isHero) + 1;
        const where = t.others.length ? `${t.others.length + 1} mesas` : 'MESA FINAL';
        return `Torneo ${t.buy / 1000}k · ${where} · quedan ${alive.length}/${t.field} · puesto ${pos || '-'} · ciegas ${this.bb / 2}/${this.bb} · líder $${alive[0].stack.toLocaleString()}`;
    },

    updateUI() {
        document.getElementById('th-info').innerText = this.tourInfo();
        document.getElementById('texasholdem-pot').innerText = this.pot().toLocaleString();
        const comm = document.getElementById('texasholdem-community-cards');
        comm.innerHTML = '';
        this.communityCards.forEach(c => comm.appendChild(this.createCardElement(c)));
        const opp = document.getElementById('texasholdem-opponents');
        const hero = document.getElementById('texasholdem-hero');
        opp.innerHTML = '';
        opp.style.flexWrap = 'wrap';
        hero.innerHTML = '';
        this.players.forEach((p, i) => {
            const box = document.createElement('div');
            box.className = 'texasholdem-player-box';
            if (p.folded) box.style.opacity = '0.5';
            if (i === this.turn) box.style.outline = '2px solid var(--primary-color)';
            const role = (i === this.dealer ? ' (D)' : '') + (i === this.sb ? ' (CP)' : i === this.big ? ' (CG)' : '');
            const title = document.createElement('div');
            title.innerText = `${p.name}${role} · $${this.stack(p).toLocaleString()} ${p.status}`;
            const cards = document.createElement('div');
            cards.className = 'cards-container poker-cards mini-cards';
            p.cards.forEach(c => {
                if (p.isHero || p.shown) return cards.appendChild(this.createCardElement(c));
                const back = document.createElement('div');
                back.className = 'card hidden-card';
                cards.appendChild(back);
            });
            box.appendChild(title);
            box.appendChild(cards);
            (p.isHero ? hero : opp).appendChild(box);
        });
        document.getElementById('texasholdem-log').innerText = this.log.slice(-6).join('\n');
        const me = this.players[this.hero()];
        const due = this.currentBet - me.bet;
        document.getElementById('texasholdem-call-btn').innerText = due > 0 ? `Igualar $${Math.min(due, this.stack(me))}` : "Pasar";
        const input = document.getElementById('texasholdem-raise');
        input.min = this.minRaise;
        if (this.turn === this.hero()) input.value = this.minRaise;
    },

    reset() {
        if (this.running) return;
        this.communityCards = [];
        document.getElementById('th-show').innerHTML = '';
        document.getElementById('th-info').innerText = this.tourInfo();
        ['texasholdem-opponents', 'texasholdem-hero', 'texasholdem-community-cards', 'texasholdem-log']
            .forEach(id => document.getElementById(id).innerHTML = '');
        document.getElementById('texasholdem-pot').innerText = '0';
        this.showMessage("Elige la ciega grande y toma asiento.", "white");
        document.getElementById('texasholdem-ante-area').classList.remove('hidden');
        document.getElementById('texasholdem-action-area').classList.add('hidden');
    },

    buildDeck() {
        this.deck = [];
        for (let s of this.suits) {
            for (let v of this.values) {
                this.deck.push({ 
                    suit: s, value: v, weight: this.getWeight(v), isRed: s === '♥' || s === '♦'
                });
            }
        }
    },    getWeight(value) {
        if (value === 'A') return 14;
        if (['J', 'Q', 'K'].includes(value)) return value === 'J' ? 11 : value === 'Q' ? 12 : 13;
        return parseInt(value);
    },    shuffle() {
        for (let i = this.deck.length - 1; i > 0; i--) {
            const j = Math.floor(rng() * (i + 1));
            [this.deck[i], this.deck[j]] = [this.deck[j], this.deck[i]];
        }
    },    createCardElement(card) {
        const div = document.createElement('div');
        div.className = `card ${card.isRed ? 'red' : ''}`;
        
        const top = document.createElement('div');
        top.innerText = `${card.value} ${card.suit}`;
        const center = document.createElement('div');
        center.style.fontSize = '2rem';
        center.style.textAlign = 'center';
        center.innerText = card.suit;
        const bottom = document.createElement('div');
        bottom.innerText = `${card.value} ${card.suit}`;
        bottom.style.transform = 'rotate(180deg)';
        
        div.appendChild(top);
        div.appendChild(center);
        div.appendChild(bottom);
        return div;
    },    showMessage(text, color) {
        const msgEl = document.getElementById('texasholdem-message');
        if(msgEl) {
            msgEl.innerText = text;
            msgEl.style.color = color || "white";
        }
    },    evaluate7(cards7) {
        if (cards7.length < 5) return { score: 0, handName: "No Hand" };
        let best = { score: -1, handName: "" };
        const getCombinations = (array, size) => {
            const result = [];
            const helper = (start, combo) => {
                if (combo.length === size) { result.push([...combo]); return; }
                for (let i = start; i < array.length; i++) {
                    combo.push(array[i]);
                    helper(i + 1, combo);
                    combo.pop();
                }
            };
            helper(0, []);
            return result;
        };

        const combos = getCombinations(cards7, 5);
        for (let hand5 of combos) {
            let res = this.evaluateHand5(hand5);
            if (res.score > best.score) best = res;
        }
        return best;
    },    evaluateHand5(cards) {
        let weights = cards.map(c => c.weight).sort((a,b) => b-a);
        let isFlush = cards.every(c => c.suit === cards[0].suit);
        
        let isStraight = false;
        if (weights[0] - weights[4] === 4 && new Set(weights).size === 5) {
            isStraight = true;
        } else if (weights.join(',') === "14,5,4,3,2") {
            isStraight = true;
            weights = [5,4,3,2,1]; 
        }

        let counts = {};
        weights.forEach(w => counts[w] = (counts[w] || 0) + 1);
        
        let pairs = [], trips = [], quads = [];
        for (let w in counts) {
            if (counts[w] === 2) pairs.push(parseInt(w));
            if (counts[w] === 3) trips.push(parseInt(w));
            if (counts[w] === 4) quads.push(parseInt(w));
        }
        pairs.sort((a,b) => b-a);
        trips.sort((a,b) => b-a);

        let cat = 0, handName = "Carta Alta";
        if (isFlush && isStraight) { cat = 8; handName = weights[0] === 14 ? "Royal Flush" : "Straight Flush"; }
        else if (quads.length) { cat = 7; handName = "Poker (4 of a kind)"; }
        else if (trips.length && pairs.length) { cat = 6; handName = "Full House"; }
        else if (isFlush) { cat = 5; handName = "Color (Flush)"; }
        else if (isStraight) { cat = 4; handName = "Escalera (Straight)"; }
        else if (trips.length) { cat = 3; handName = "Trío (3 of a kind)"; }
        else if (pairs.length === 2) { cat = 2; handName = "Doble Pareja"; }
        else if (pairs.length) { cat = 1; handName = "Pareja"; }

        // Desempate: primero las cartas repetidas, luego los kickers
        const order = [...weights].sort((a, b) => counts[b] - counts[a] || b - a);
        const score = order.reduce((acc, w) => acc * 15 + w, cat);
        return { score, handName };
    }
};
