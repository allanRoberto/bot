const axios = require('axios');
const WebSocket = require('ws');

// Classe para gerenciar cookies manualmente
class CookieManager {
    constructor() {
        this.cookies = {};
    }
    
    // Extrai cookies do header set-cookie
    extractCookies(setCookieHeaders) {
        if (!setCookieHeaders) return;
        
        const cookieArray = Array.isArray(setCookieHeaders) ? setCookieHeaders : [setCookieHeaders];
        
        cookieArray.forEach(cookie => {
            const [nameValue] = cookie.split(';');
            const [name, value] = nameValue.split('=');
            this.cookies[name.trim()] = value ? value.trim() : '';
        });
    }
    
    // Retorna string de cookies para header
    getCookieString() {
        return Object.entries(this.cookies)
            .map(([name, value]) => `${name}=${value}`)
            .join('; ');
    }
    
    // Retorna um cookie específico
    getCookie(name) {
        return this.cookies[name];
    }
}
// ============================================
// CORES PARA TERMINAL (OPCIONAL)
// ============================================
const colors = {
    reset: '\x1b[0m',
    green: '\x1b[32m',
    red: '\x1b[31m',
    yellow: '\x1b[33m',
    cyan: '\x1b[36m',
    magenta: '\x1b[35m',
    bold: '\x1b[1m'
};

// ============================================
// PROCESSAR ARGUMENTOS DA LINHA DE COMANDO
// ============================================

function parseArguments() {
    const args = process.argv.slice(2);
    let config = {
        url: null,
        apostas: [],
        valorPorAposta: '0.5' // valor padrão
    };
    
    for (let i = 0; i < args.length; i++) {
        if (args[i] === '--url' && args[i + 1]) {
            config.url = args[i + 1];
            i++;
        }
        else if (args[i] === '--aposta' && args[i + 1]) {
            config.apostas = args[i + 1].split(',').map(num => num.trim());
            i++;
        }
        else if (args[i] === '--valor' && args[i + 1]) {
            config.valorPorAposta = args[i + 1];
            i++;
        }
        else if (args[i] === '--help' || args[i] === '-h') {
            showHelp();
            process.exit(0);
        }
    }
    
    // Validar argumentos obrigatórios
    if (!config.url || config.apostas.length === 0) {
        console.error('❌ Erro: Parâmetros obrigatórios faltando!\n');
        showHelp();
        process.exit(1);
    }
    
    return config;
}

function showHelp() {
    console.log('========================================');
    console.log('🎰 BOT DE APOSTAS - ROLETA');
    console.log('========================================');
    console.log('');
    console.log('USO:');
    console.log('  node bot.js --url <websocket_url> --aposta <números> [--valor <valor>]');
    console.log('');
    console.log('PARÂMETROS:');
    console.log('  --url     URL do WebSocket (obrigatório)');
    console.log('            Exemplo: --url "wss://casino.com/ws"');
    console.log('');
    console.log('  --aposta  Números para apostar, separados por vírgula (obrigatório)');
    console.log('            Exemplo: --aposta 1,10,12');
    console.log('');
    console.log('  --valor   Valor de cada aposta (opcional, padrão: 0.5)');
    console.log('            Exemplo: --valor 1.0');
    console.log('');
    console.log('  --help    Mostra esta mensagem de ajuda');
    console.log('');
    console.log('EXEMPLOS:');
    console.log('  node bot.js --url "wss://casino.com/ws" --aposta 5');
    console.log('  node bot.js --url "wss://casino.com/ws" --aposta 1,10,12');
    console.log('  node bot.js --url "wss://casino.com/ws" --aposta 0,2,4,6 --valor 2.5');
    console.log('');
}

// ============================================
// PROCESSAR CONFIGURAÇÃO
// ============================================

const CONFIG = parseArguments();

console.log('========================================');
console.log('🎰 BOT DE APOSTAS INICIADO');
console.log('========================================');
console.log('');
console.log('📋 CONFIGURAÇÃO:');
console.log('   WebSocket:', CONFIG.url.substring(0, 50) + '...');
console.log('   Apostas:', CONFIG.apostas.join(', '));
console.log('   Valor por aposta:', CONFIG.valorPorAposta);
console.log('   Total por rodada:', (CONFIG.valorPorAposta * CONFIG.apostas.length).toFixed(2));
console.log('');

// ============================================
// ESTATÍSTICAS DA SESSÃO
// ============================================

const stats = {
    rodadas: 0,
    vitorias: 0,
    derrotas: 0,
    totalApostado: 0,
    totalGanho: 0,
    saldoLiquido: 0,
    ultimoGameId: null,
    historicoRodadas: []
};

// ============================================
// MÉTODOS PARA GERAR CHECKSUM
// ============================================

function generateChecksumTimestamp() {
    return Date.now().toString();
}

// ============================================
// PARSER PARA EXTRAIR DADOS DO XML
// ============================================

function parseBetsOpenMessage(xmlMessage) {
    const gameMatch = xmlMessage.match(/game="([^"]+)"/);
    const tableMatch = xmlMessage.match(/table="([^"]+)"/);
    const seqMatch = xmlMessage.match(/seq="([^"]+)"/);
    
    if (gameMatch && tableMatch) {
        return {
            game: gameMatch[1],
            table: tableMatch[1],
            seq: seqMatch ? seqMatch[1] : null
        };
    }
    return null;
}

function parseWinMessage(xmlMessage) {
    const gameIdMatch = xmlMessage.match(/gameId="([^"]+)"/);
    const winMatch = xmlMessage.match(/win="([^"]+)"/);
    const nwbMatch = xmlMessage.match(/nwb="([^"]+)"/);
    const megawinMatch = xmlMessage.match(/megawin="([^"]+)"/);
    const tableMatch = xmlMessage.match(/table="([^"]+)"/);
    const seqMatch = xmlMessage.match(/seq="([^"]+)"/);
    
    if (gameIdMatch && winMatch && nwbMatch) {
        return {
            gameId: gameIdMatch[1],
            win: parseFloat(winMatch[1]),
            netWinBalance: parseFloat(nwbMatch[1]),
            megawin: megawinMatch ? megawinMatch[1] === 'true' : false,
            table: tableMatch ? tableMatch[1] : null,
            seq: seqMatch ? seqMatch[1] : null
        };
    }
    return null;
}

// ============================================
// FUNÇÃO PARA MOSTRAR ESTATÍSTICAS
// ============================================

function showStats(showHeader = true) {
    if (showHeader) {
        console.log('');
        console.log('📊 ESTATÍSTICAS DA SESSÃO:');
        console.log('═══════════════════════════════════════');
    }
    
    const winRate = stats.rodadas > 0 ? ((stats.vitorias / stats.rodadas) * 100).toFixed(1) : 0;
    const avgWin = stats.vitorias > 0 ? (stats.totalGanho / stats.vitorias).toFixed(2) : 0;
    
    console.log(`   Rodadas jogadas: ${stats.rodadas}`);
    console.log(`   Vitórias: ${colors.green}${stats.vitorias}${colors.reset} | Derrotas: ${colors.red}${stats.derrotas}${colors.reset}`);
    console.log(`   Taxa de vitória: ${winRate}%`);
    console.log(`   Total apostado: ${colors.yellow}${stats.totalApostado.toFixed(2)}${colors.reset}`);
    console.log(`   Total ganho: ${colors.green}${stats.totalGanho.toFixed(2)}${colors.reset}`);
    
    const saldoColor = stats.saldoLiquido >= 0 ? colors.green : colors.red;
    const saldoSymbol = stats.saldoLiquido >= 0 ? '+' : '';
    console.log(`   ${colors.bold}SALDO LÍQUIDO: ${saldoColor}${saldoSymbol}${stats.saldoLiquido.toFixed(2)}${colors.reset}`);
    
    if (stats.vitorias > 0) {
        console.log(`   Ganho médio por vitória: ${avgWin}`);
    }
}

// ============================================
// CONFIGURAÇÃO BASE DA APOSTA
// ============================================

const BASE_BET_PARAMS = {
    channel: 'table-5bzl2835s5ruvweg',
    game: 'roulette_desktop',
    gameId: null,
    userId: 'ppc1735139140386',
    betAmount: CONFIG.valorPorAposta,
    betCode: null
};

// Estado da conexão
let waitingForBetsOpen = true;
let betsAreOpen = false;
let currentRoundInfo = null;

// ============================================
// FUNÇÃO PARA ENVIAR TODAS APOSTAS
// ============================================

function sendBets(ws, gameInfo) {
    console.log('🎲 ENVIANDO APOSTAS:');
    console.log('   Game ID:', gameInfo.game);
    console.log('   Mesa:', gameInfo.table);
    console.log('   Sequência:', gameInfo.seq);
    console.log('');

    currentRoundInfo = {
        gameId: gameInfo.game,
        table: gameInfo.table,
        seq: gameInfo.seq,
        apostas: CONFIG.apostas,
        valorPorAposta: CONFIG.valorPorAposta,
        valorTotal: CONFIG.valorPorAposta * CONFIG.apostas.length,
        timestamp: new Date().toISOString()
    };

    stats.ultimoGameId = gameInfo.game;

    const checksum = generateChecksumTimestamp();

    const betsXML = CONFIG.apostas.map(num => {
        const betCode = Number(num) + 3;
        return `<bet amt="${CONFIG.valorPorAposta}" bc="${betCode}" ck="${checksum}" />`;
    }).join("");

    const MESSAGE_TO_SEND =
        `<command channel="table-${gameInfo.table}" >` +
        `<lpbet gm="${BASE_BET_PARAMS.game}" gId="${gameInfo.game}" uId="${BASE_BET_PARAMS.userId}" ck="${checksum}">` +
        betsXML +
        `</lpbet></command>`;

    
    console.log(`   Apostando em: ${CONFIG.apostas.join(", ")} - Valor por aposta: ${CONFIG.valorPorAposta}`);

    ws.send(MESSAGE_TO_SEND);

    const valorRodada = CONFIG.valorPorAposta * CONFIG.apostas.length;
    stats.totalApostado += valorRodada;
    stats.rodadas++;

    console.log('');
    console.log('✅ Todas as apostas da rodada enviadas!');
    console.log('   Total apostado nesta rodada:', valorRodada.toFixed(2));
    console.log('');
    console.log('⏳ Aguardando resultado...');

    betsAreOpen = false;
    waitingForBetsOpen = true;
}

// ============================================
// PROCESSAR RESULTADO DA RODADA
// ============================================

function processWinMessage(winData) {
    console.log('');
    console.log('═══════════════════════════════════════');
    console.log('🎰 RESULTADO DA RODADA:');
    console.log('═══════════════════════════════════════');
    console.log('   Game ID:', winData.gameId);
    
    const valorApostado = currentRoundInfo ? currentRoundInfo.valorTotal : (CONFIG.valorPorAposta * CONFIG.apostas.length);
    const ganho = winData.win;
    const balanco = winData.netWinBalance;
    
    const venceu = ganho > 0;
    
    if (venceu) {
        stats.vitorias++;
        stats.totalGanho += ganho;
        
        if (winData.megawin) {
            console.log(`   ${colors.bold}${colors.magenta}🎊 MEGA WIN! 🎊${colors.reset}`);
        }
        console.log(`   ${colors.green}✅ VITÓRIA!${colors.reset}`);
        console.log(`   Valor ganho: ${colors.green}+${ganho.toFixed(2)}${colors.reset}`);
    } else {
        stats.derrotas++;
        console.log(`   ${colors.red}❌ DERROTA${colors.reset}`);
        console.log(`   Valor perdido: ${colors.red}-${valorApostado.toFixed(2)}${colors.reset}`);
    }
    
    stats.saldoLiquido = balanco;
    
    const balanceColor = balanco >= 0 ? colors.green : colors.red;
    const balanceSymbol = balanco >= 0 ? '+' : '';
    console.log(`   Balanço líquido total: ${balanceColor}${balanceSymbol}${balanco.toFixed(2)}${colors.reset}`);
    
    stats.historicoRodadas.push({
        gameId: winData.gameId,
        venceu: venceu,
        ganho: ganho,
        apostado: valorApostado,
        balanco: balanco,
        timestamp: new Date().toISOString()
    });
    
    const winRate = ((stats.vitorias / stats.rodadas) * 100).toFixed(1);
    console.log('');
    console.log(`   📈 Rodadas: ${stats.rodadas} | Vitórias: ${stats.vitorias} (${winRate}%) | Saldo: ${balanceColor}${balanceSymbol}${stats.saldoLiquido.toFixed(2)}${colors.reset}`);
    console.log('═══════════════════════════════════════');
    console.log('');
    console.log('⏳ Aguardando próxima rodada...');
    console.log('');
}

// ============================================
// CONEXÃO WEBSOCKET
// ============================================


/* 
console.log('🔄 Conectando ao WebSocket...');
console.log('');

const ws = new WebSocket(CONFIG.url);

ws.on('open', () => {
    console.log('✅ CONECTADO COM SUCESSO!');
    console.log('');
    console.log('⏳ AGUARDANDO ABERTURA DE APOSTAS...');
    console.log('   Esperando mensagem: <betsopen>');
    console.log('');
});

ws.on('message', (data) => {
    const message = data.toString();
    
    if (!message.includes('betsopen') && !message.includes('betsclose') && !message.includes('<win')) {
        if (message.length > 100) {
            console.log('📥 Mensagem:', message.substring(0, 100) + '...');
        }
    }
    
    if (message.includes('<betsopen') && message.includes('</betsopen>')) {
        console.log('');
        console.log('═══════════════════════════════════════');
        console.log('🎰 APOSTAS ABERTAS - NOVA RODADA!');
        console.log('═══════════════════════════════════════');
        
        const gameInfo = parseBetsOpenMessage(message);
        
        if (gameInfo) {
            betsAreOpen = true;
            waitingForBetsOpen = false;
            
            const delayMs = 100;
            setTimeout(() => {
                if (betsAreOpen) {
                    sendBets(ws, gameInfo);
                }
            }, delayMs);
        } else {
            console.error('❌ Erro ao fazer parse da mensagem betsopen');
        }
    }
    else if (message.includes('<betsclose') || message.includes('</betsclose>')) {
        console.log('🚫 Apostas fechadas - Girando roleta...');
        betsAreOpen = false;
        waitingForBetsOpen = true;
    }
    else if (message.includes('<win') && message.includes('</win>')) {
        const winData = parseWinMessage(message);
        if (winData) {
            processWinMessage(winData);
        }
    }
});

ws.on('error', (error) => {
    console.error('');
    console.error('❌ ERRO NO WEBSOCKET:', error.message);
    
    if (error.code === 'ECONNREFUSED') {
        console.error('   Não foi possível conectar ao servidor');
        console.error('   Verifique se a URL está correta (use aspas na URL)');
    }
});

ws.on('close', (code, reason) => {
    console.log('');
    console.log('🔌 CONEXÃO FECHADA');
    console.log('   Código:', code);
    if (reason) console.log('   Razão:', reason.toString());
    
    showStats();
    console.log('');
});

process.on('SIGINT', () => {
    console.log('\n');
    console.log('👋 ENCERRANDO BOT...');
    showStats();
    
    if (stats.historicoRodadas.length > 0) {
        console.log('');
        console.log('📜 ÚLTIMAS RODADAS:');
        const ultimasRodadas = stats.historicoRodadas.slice(-5);
        ultimasRodadas.forEach((rodada, index) => {
            const resultado = rodada.venceu ? `${colors.green}WIN${colors.reset}` : `${colors.red}LOSS${colors.reset}`;
            console.log(`   ${index + 1}. Game ${rodada.gameId}: ${resultado} | Balanço: ${rodada.balanco.toFixed(2)}`);
        });
    }
    
    console.log('');
    ws.close();
    process.exit(0);
}); */


async function loginAndGetToken(email, password) {
    try {
        
        const response = await axios.post(
            "https://auth.revesbot.com.br/api/auth/login", 
            {
                email: email,
                password: password
            },
            {
                headers: {
                    'Content-Type': 'application/json',
                    'Accept': 'application/json',
                    'Origin': 'https://auth.revesbot.com.br',
                    'Referer': 'https://auth.revesbot.com.br/'
                }
            }
        );
        
        
        
        // Criar gerenciador de cookies
        const cookieManager = new CookieManager();
        cookieManager.extractCookies(response.headers['set-cookie']);
        
        // Obter o token do cookie
        const token = cookieManager.getCookie('bookmaker_token');
        
        if (!token) {
            throw new Error('Token não encontrado nos cookies');
        }
        
        console.log('✅ Login realizado com sucesso!')

        return {
            token: token,
            cookieManager: cookieManager,
            cookieString: cookieManager.getCookieString()
        };
    } catch (error) {
        console.error('Erro no login:', error.response?.data || error.message);
        throw error;
    }
}

const puppeteer = require('puppeteer');

async function getWebSocketUrlWithPuppeteer(gameLink, auth) {
    const browser = await puppeteer.launch({ 
        headless: true, // Mude para 'new' ou true em produção
        args: [
            '--no-sandbox', 
            '--disable-setuid-sandbox',
            '--disable-web-security',
            '--disable-features=IsolateOrigins,site-per-process'
        ]
    });
    
    try {
        const page = await browser.newPage();
        
        // Configurar User-Agent
        await page.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36');
        
        // Array para capturar URLs de WebSocket
        const webSocketUrls = [];
        
        // Interceptar criação de WebSockets ANTES de navegar
        await page.evaluateOnNewDocument(() => {
            // Interceptar WebSocket
            const originalWebSocket = window.WebSocket;
            window.WebSocket = new Proxy(originalWebSocket, {
                construct(target, args) {
                    const url = args[0];
                    console.log('WS_INTERCEPTED:', url);
                    window.__wsUrls = window.__wsUrls || [];
                    window.__wsUrls.push(url);
                    return new target(...args);
                }
            });
            
            // Interceptar fetch para debug
            const originalFetch = window.fetch;
            window.fetch = function(...args) {
                console.log('FETCH_INTERCEPTED:', args[0]);
                return originalFetch.apply(this, args);
            };
        });
        
        // Listener para capturar logs do console
        page.on('console', msg => {
            const text = msg.text();
            if (text.includes('WS_INTERCEPTED:')) {
                const url = text.split('WS_INTERCEPTED:')[1].trim();
                webSocketUrls.push(url);
            }
        });
        
        // Listener para WebSocket nativo do Puppeteer
        page.on('websocket', ws => {
            console.log('WebSocket detectado (evento nativo):', ws.url());
            webSocketUrls.push(ws.url());
        });
        
        // Navegar para a página
        await page.goto(gameLink, { 
            waitUntil: 'networkidle2',
            timeout: 60000 
        });
        
        // Aguardar - use page.waitForTimeout em versões antigas ou sleep em versões novas
        try {
            // Para versões mais novas do Puppeteer
            await new Promise(resolve => setTimeout(resolve, 10000));
        } catch {
            // Para versões mais antigas
            await page.waitForTimeout(10000);
        }
        
        // Tentar capturar URLs armazenadas
        const capturedUrls = await page.evaluate(() => {
            return window.__wsUrls || [];
        });
        

        
        // Combinar todas as URLs encontradas
        const allUrls = [...new Set([...capturedUrls, ...webSocketUrls])];
        
        if (allUrls.length > 0) {
            // Filtrar por Pragmatic
            const pragmaticUrl = allUrls.find(url => 
                url.includes('pragmatic') || 
                url.includes('livecasino') ||
                url.includes('game')
            );
            
            if (pragmaticUrl) {
                console.log('✅ WebSocket URL encontrada:', pragmaticUrl);
                return pragmaticUrl;
            }
            
            // Se não encontrou Pragmatic, retornar a primeira
            console.log('✅ Usando primeira URL encontrada:', allUrls[0]);
            return allUrls[0];
        }
        
        // Última tentativa - procurar no DOM
        const domSearch = await page.evaluate(() => {
            const scripts = Array.from(document.querySelectorAll('script'));
            for (const script of scripts) {
                const content = script.textContent || script.innerHTML;
                const matches = content.match(/(wss?:\/\/[^\s"']+)/gi);
                if (matches) {
                    return matches;
                }
            }
            return [];
        });
        
        
        if (domSearch && domSearch.length > 0) {
            const wsUrl = domSearch.find(url => url.includes('wss://'));
            if (wsUrl) return wsUrl;
        }
        
        // Tirar screenshot para debug
        await page.screenshot({ path: 'debug.png' });
        console.log('Screenshot salva em debug.png');
        
        throw new Error('WebSocket URL não encontrada após todas as tentativas');
        
    } catch (error) {
        console.error('Erro no Puppeteer:', error);
        throw error;
    } finally {
        await browser.close();
    }
}

// Função alternativa mais simples
async function waitAndRetry(page, maxAttempts = 5) {
    for (let i = 0; i < maxAttempts; i++) {
        console.log(`Tentativa ${i + 1} de ${maxAttempts}...`);
        
        // Aguardar 3 segundos
        await new Promise(resolve => setTimeout(resolve, 3000));
        
        // Verificar se existe WebSocket
        const wsUrl = await page.evaluate(() => {
            // Procurar em variáveis globais comuns
            const possibleVars = ['ws', 'websocket', 'socket', 'connection', 'gameSocket'];
            for (const varName of possibleVars) {
                if (window[varName] && window[varName].url) {
                    return window[varName].url;
                }
            }
            
            // Procurar no window.__wsUrls se existir
            if (window.__wsUrls && window.__wsUrls.length > 0) {
                return window.__wsUrls[0];
            }
            
            return null;
        });
        
        if (wsUrl) {
            console.log('WebSocket encontrado:', wsUrl);
            return wsUrl;
        }
    }
    
    return null;
}

// Função principal atualizada
async function getWebSocketUrl(gameId, auth) {
    try {
        
        // Obter o link do jogo
        const response = await axios.get(
            `https://auth.revesbot.com.br/api/start-game/${gameId}`,
            {
                headers: {
                    'Cookie': `bookmaker_token=${auth.token}`,
                    'Accept': 'application/json',
                    'Origin': 'https://auth.revesbot.com.br',
                    'Referer': `https://auth.revesbot.com.br/play/${gameId}`
                }
            }
        );
        
        if (!response.data.success || !response.data.link) {
            throw new Error('Falha ao iniciar o jogo: ' + (response.data.message || 'Link não retornado'));
        }
        
        const gameLink = response.data.link;
        
        // Usar Puppeteer para extrair WebSocket URL
        const wsUrl = await getWebSocketUrlWithPuppeteer(gameLink, auth);
        
        return wsUrl;
        
    } catch (error) {
        console.error('Erro ao obter WebSocket:', error.message);
        throw error;
    }
}


// Função exemplo de aposta
async function fazerAposta(signal) {
    console.log('');
    console.log(`Apostando: ${signal.bets} na mesa ${signal.roulette_name}`);
    console.log('');
    // Fazer login
    const auth = await loginAndGetToken('allan.rsti@gmail.com', '419300@Al');
        
    console.log('\n✅ Autenticação realizada com sucesso');    
    // Obter URL do WebSocket
    const urlGame = await getWebSocketUrl(450, auth);
    
    const ws = new WebSocket(urlGame)

    ws.on('open', () => {
        console.log(`✅ Conectado com a mesa ${signal.roulette_name} com sucesso!`);
        console.log('');
        console.log('⏳ Aguardando a abertura da mesa...');
        console.log('');
    });
    
    ws.on('message', (data) => {
        const message = data.toString();
        
        if (!message.includes('betsopen') && !message.includes('betsclose') && !message.includes('<win')) {
            if (message.length > 100) {
                //console.log('📥 Mensagem:', message.substring(0, 100) + '...');
            }
        }
        
        if (message.includes('<betsopen') && message.includes('</betsopen>')) {
            console.log('');
            console.log('═══════════════════════════════════════');
            console.log('🎰 APOSTAS ABERTAS - NOVA RODADA!');
            console.log('═══════════════════════════════════════');
            
            const gameInfo = parseBetsOpenMessage(message);
            
            if (gameInfo) {
                betsAreOpen = true;
                waitingForBetsOpen = false;
                
                const delayMs = 100;
                setTimeout(() => {
                    if (betsAreOpen) {
                        sendBets(ws, gameInfo);
                    }
                }, delayMs);
            } else {
                console.error('❌ Erro ao fazer parse da mensagem betsopen');
            }
        }
        else if (message.includes('<betsclose') || message.includes('</betsclose>')) {
            console.log('🚫 Apostas fechadas - Girando roleta...');
            betsAreOpen = false;
            waitingForBetsOpen = true;
        }
        else if (message.includes('<win') && message.includes('</win>')) {
            const winData = parseWinMessage(message);
            if (winData) {
                processWinMessage(winData);
            }
        }
    });
    
    ws.on('error', (error) => {
        console.error('');
        console.error('❌ ERRO NO WEBSOCKET:', error.message);
        
        if (error.code === 'ECONNREFUSED') {
            console.error('   Não foi possível conectar ao servidor');
            console.error('   Verifique se a URL está correta (use aspas na URL)');
        }
    });
    
    ws.on('close', (code, reason) => {
        console.log('');
        console.log('🔌 CONEXÃO FECHADA');
        console.log('   Código:', code);
        if (reason) console.log('   Razão:', reason.toString());
        
        showStats();
        console.log('');
    });


}

const filasMesas = new Map(); // chave = slug da mesa, valor = array de sinais
const executandoMesas = new Map(); // chave = slug, valor = true/false


// Função que processa a fila de uma mesa
async function processarFila(slugMesa) {

    const fila = filasMesas.get(signal.roulette_name);
    
    if (!fila || fila.length === 0) return;

    // Marca que a mesa está executando uma aposta
    executandoMesas.set(signal.roulette_name, true);

    const signal = fila.shift(); // pega o próximo sinal da fila
    
    try {


        await fazerAposta(signal);

        console.log('');
        console.log(`Aposta concluída na mesa ${signal.roulette_name}`);
        console.log('');

    } catch (err) {
        console.error(`Erro ao apostar na mesa ${signal.roulette_name}:`, err);
    } finally {
        // Quando a aposta termina, processa próximo da fila
        executandoMesas.set(signal.roulette_name, false);
        if (fila.length > 0) {
            processarFila(signal.roulette_name);
        }
    }
}



// Função principal
async function main() {
    try {

        const ws_signals = new WebSocket('wss://api.revesbot.com.br/ws/signals')

        ws_signals.on('open', () => {
            console.log('');
            console.log('✅ Aguardando sinais ...');
            console.log('');

        })

        ws_signals.on('message', (data) => {
            try {
                const signal = JSON.parse(data.toString());
                const slugMesa = signal.roulette_name;
        
                // Cria fila da mesa se não existir
                if (!filasMesas.has(slugMesa)) {
                    filasMesas.set(slugMesa, []);
                }
        
                // Adiciona sinal à fila
                filasMesas.get(slugMesa).push(signal);
        
                // Se não estiver executando nada na mesa, inicia a aposta
                if (!executandoMesas.get(slugMesa)) {
                    processarFila(signal);
                }
        
            } catch (err) {
                console.error('Erro ao processar sinal:', err);
            }
        });



        /* console.log('=== Iniciando processo de autenticação e obtenção do WebSocket ===\n');
        
        // Fazer login
        const auth = await loginAndGetToken('allan.rsti@gmail.com', '419300@Al');
        
        console.log('\n✅ Autenticação realizada com sucesso');
        console.log('Cookies disponíveis:', Object.keys(auth.cookieManager.cookies));
        
        // Aguardar um pouco antes da próxima requisição
        await new Promise(resolve => setTimeout(resolve, 1000));
        
        // Obter URL do WebSocket
        console.log('\n=== Buscando URL do WebSocket ===\n');
        const urlGame = await getWebSocketUrl(450, auth);
        
        console.log('\n✅ URL do WebSocket obtida com sucesso:');
        console.log(urlGame);

        
        console.log('🔄 Conectando ao WebSocket...');

        const ws = new WebSocket(urlGame)

        ws.on('open', () => {
            console.log('✅ CONECTADO COM SUCESSO!');
            console.log('');
            console.log('⏳ AGUARDANDO ABERTURA DE APOSTAS...');
            console.log('   Esperando mensagem: <betsopen>');
            console.log('');
        });

        ws.on('message', (data) => {
            const message = data.toString();
            
            if (!message.includes('betsopen') && !message.includes('betsclose') && !message.includes('<win')) {
                if (message.length > 100) {
                    console.log('📥 Mensagem:', message.substring(0, 100) + '...');
                }
            }
            
            if (message.includes('<betsopen') && message.includes('</betsopen>')) {
                console.log('');
                console.log('═══════════════════════════════════════');
                console.log('🎰 APOSTAS ABERTAS - NOVA RODADA!');
                console.log('═══════════════════════════════════════');
                
                const gameInfo = parseBetsOpenMessage(message);
                
                if (gameInfo) {
                    betsAreOpen = true;
                    waitingForBetsOpen = false;
                    
                    const delayMs = 100;
                    setTimeout(() => {
                        if (betsAreOpen) {
                            sendBets(ws, gameInfo);
                        }
                    }, delayMs);
                } else {
                    console.error('❌ Erro ao fazer parse da mensagem betsopen');
                }
            }
            else if (message.includes('<betsclose') || message.includes('</betsclose>')) {
                console.log('🚫 Apostas fechadas - Girando roleta...');
                betsAreOpen = false;
                waitingForBetsOpen = true;
            }
            else if (message.includes('<win') && message.includes('</win>')) {
                const winData = parseWinMessage(message);
                if (winData) {
                    processWinMessage(winData);
                }
            }
        });

        ws.on('error', (error) => {
            console.error('');
            console.error('❌ ERRO NO WEBSOCKET:', error.message);
            
            if (error.code === 'ECONNREFUSED') {
                console.error('   Não foi possível conectar ao servidor');
                console.error('   Verifique se a URL está correta (use aspas na URL)');
            }
        });

        ws.on('close', (code, reason) => {
            console.log('');
            console.log('🔌 CONEXÃO FECHADA');
            console.log('   Código:', code);
            if (reason) console.log('   Razão:', reason.toString());
            
            showStats();
            console.log('');
        });

        process.on('SIGINT', () => {
            console.log('\n');
            console.log('👋 ENCERRANDO BOT...');
            showStats();
            
            if (stats.historicoRodadas.length > 0) {
                console.log('');
                console.log('📜 ÚLTIMAS RODADAS:');
                const ultimasRodadas = stats.historicoRodadas.slice(-5);
                ultimasRodadas.forEach((rodada, index) => {
                    const resultado = rodada.venceu ? `${colors.green}WIN${colors.reset}` : `${colors.red}LOSS${colors.reset}`;
                    console.log(`   ${index + 1}. Game ${rodada.gameId}: ${resultado} | Balanço: ${rodada.balanco.toFixed(2)}`);
                });
            }
            
            console.log('');
            ws.close();
            process.exit(0);
        }); 
        
 */
    } catch (error) {
        console.error('\n❌ Erro no processo:', error.message);
        process.exit(1);
    }
}

// Executar se for o arquivo principal
if (require.main === module) {
    main();
}

// Exportar funções para uso em outros arquivos
module.exports = {
    loginAndGetToken,
    getWebSocketUrl,
    CookieManager,
    main
};