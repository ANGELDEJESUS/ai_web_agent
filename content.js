// content.js
let aiContainer = null;
let shadowRoot = null;
let recognition = null;
let isRecording = false;

// Escuchar la orden del Background para mostrar el widget
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.action === 'toggle_floating_ui') {
        toggleWidget();
    }
});

function toggleWidget() {
    if (aiContainer) {
        const isVisible = aiContainer.style.display === 'none';
        aiContainer.style.display = isVisible ? 'block' : 'none';
        
        // Guardamos el nuevo estado visual
        chrome.storage.local.set({ widgetVisible: isVisible });
        return;
    }

    // 1. Crear el contenedor principal
    aiContainer = document.createElement('div');
    aiContainer.id = 'ai-agent-host';
    aiContainer.style.position = 'fixed';
    aiContainer.style.bottom = '20px';
    aiContainer.style.right = '20px';
    aiContainer.style.zIndex = '999999'; // Asegura que esté por encima de todo
    
    // 2. Crear el Shadow DOM para aislar el CSS
    shadowRoot = aiContainer.attachShadow({ mode: 'open' });

    // 3. Inyectar HTML y CSS dentro del Shadow DOM
    shadowRoot.innerHTML = `
        <style>
            .widget-box {
                background: #1e1e1e;
                color: #ffffff;
                padding: 15px 20px;
                border-radius: 12px;
                box-shadow: 0 10px 25px rgba(0,0,0,0.3);
                font-family: system-ui, -apple-system, sans-serif;
                width: 250px;
                display: flex;
                flex-direction: column;
                gap: 10px;
                border: 1px solid #333;
            }
            button {
                background: #2563eb;
                color: white;
                border: none;
                padding: 10px;
                border-radius: 6px;
                cursor: pointer;
                font-weight: bold;
                transition: background 0.2s;
            }
            button:hover { background: #1d4ed8; }
            button.recording { background: #dc2626; animation: pulse 1.5s infinite; }
            #status { font-size: 13px; color: #a3a3a3; text-align: center; }
            
            @keyframes pulse {
                0% { opacity: 1; }
                50% { opacity: 0.7; }
                100% { opacity: 1; }
            }
        </style>
        <div class="widget-box">
            <h4 style="margin:0; text-align:center;">Agente IA</h4>
            <button id="btn-mic">Encender Micrófono</button>
            <div id="status">Esperando instrucción...</div>
        </div>
    `;

    document.body.appendChild(aiContainer);
    shadowRoot.getElementById('btn-mic').addEventListener('click', toggleMicrophone);
    
    // Guardamos que el widget acaba de ser creado y es visible
    chrome.storage.local.set({ widgetVisible: true });
}

// ---- LOGICA DEL MICRÓFONO MEJORADA ----
function toggleMicrophone() {
    const btn = shadowRoot.getElementById('btn-mic');
    const status = shadowRoot.getElementById('status');

    // Si ya está grabando y el usuario hace clic, apagamos todo intencionalmente
    if (isRecording) {
        isRecording = false; // Bandera en false para evitar el auto-reinicio
        if(recognition) recognition.stop();
        return;
    }

    if (!('webkitSpeechRecognition' in window)) {
        status.innerText = "Navegador no soportado";
        return;
    }

    recognition = new webkitSpeechRecognition();
    recognition.continuous = true; // <-- CAMBIO 1: Modo continuo activado
    recognition.interimResults = false;
    recognition.lang = 'es-MX';

    recognition.onstart = () => {
        isRecording = true;
        btn.innerText = "Detener IA";
        btn.classList.add('recording');
        status.innerText = "Escuchando continuamente...";
        
        // Guardamos que la IA está activa
        chrome.storage.local.set({ iaRecording: true });
    };

 recognition.onresult = (event) => {
        const textoFinal = event.results[event.results.length - 1][0].transcript.trim();
        status.innerText = `Procesando: "${textoFinal}"`;
        
        // 1. Extraemos el DOM en ese exacto instante
        const domActual = extractInteractiveDOM(); // Tu función del TreeWalker
        
        // 2. Le enviamos todo al background
        chrome.runtime.sendMessage({
            action: 'send_to_ai',
            voiceText: textoFinal,
            domState: domActual
        });
    };

    recognition.onerror = (event) => {
        // Interceptamos el aborto. Es inofensivo si fue el usuario quien detuvo el proceso.
        if (event.error === 'aborted') {
            console.warn("Reconocimiento abortado (Interrupción de hardware o apagado manual).");
            return; // Salimos temprano para no alterar la bandera isRecording
        }

        console.error("Error crítico de voz:", event.error);
        
        // Solo apagamos el motor permanentemente si es un error irrecuperable
        if (event.error === 'not-allowed' || event.error === 'network') {
            isRecording = false;
            
            // Actualizamos la interfaz para reflejar la caída
            const btn = shadowRoot.getElementById('btn-mic');
            btn.innerText = "Encender Micrófono";
            btn.classList.remove('recording');
            shadowRoot.getElementById('status').innerText = "Micrófono bloqueado o sin red";
        }
    };

    recognition.onend = () => {
        if (isRecording) {
            console.log("Reiniciando micrófono por inactividad...");
            try { recognition.start(); } catch (e) { console.error(e); }
        } else {
            btn.innerText = "Encender Micrófono";
            btn.classList.remove('recording');
            status.innerText = "Micrófono apagado";
            
            // Guardamos que la IA se apagó intencionalmente
            chrome.storage.local.set({ iaRecording: false });
        }
    };
    recognition.start();
}
// --- SISTEMA DE PERSISTENCIA DE ESTADO ---

// 1. Al cargar la página, leemos el estado guardado
chrome.storage.local.get(['widgetVisible', 'iaRecording'], (estado) => {
    if (estado.widgetVisible) {
        toggleWidget(); // Construimos la UI
        
        // Si estaba grabando, intentamos reanudar automáticamente
        if (estado.iaRecording) {
            // Un pequeño retraso para permitir que el DOM se asiente
            setTimeout(() => {
                toggleMicrophone();
            }, 500);
        }
    }
});

// --- MOTOR DE EXTRACCIÓN DEL DOM ---

function extractInteractiveDOM() {
    const elementosInteractivos = [];
    let aiIdCounter = 1;

    // 1. Usamos TreeWalker para recorrer el DOM de forma ultra-eficiente
    const walker = document.createTreeWalker(
        document.body,
        NodeFilter.SHOW_ELEMENT,
        {
            acceptNode: function(node) {
                const tag = node.tagName.toLowerCase();
                // Queremos botones, enlaces, y campos de texto/selección
                if (tag === 'button' || tag === 'a' || tag === 'input' || tag === 'select' || tag === 'textarea') {
                    return NodeFilter.FILTER_ACCEPT;
                }
                // También aceptamos divs/spans que actúen como botones
                if (node.getAttribute('role') === 'button' || node.getAttribute('onclick')) {
                    return NodeFilter.FILTER_ACCEPT;
                }
                return NodeFilter.FILTER_SKIP;
            }
        }
    );

    let node;
    while ((node = walker.nextNode())) {
        // 2. Filtramos elementos ocultos por CSS
        const style = window.getComputedStyle(node);
        if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
            continue;
        }

        // 3. Filtramos elementos que no ocupan espacio real en pantalla
        const rect = node.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) {
            continue;
        }

        // 4. Extraemos el texto útil o el placeholder
        let texto = node.innerText || node.value || node.getAttribute('aria-label') || node.getAttribute('placeholder') || node.title || '';
        texto = texto.trim().substring(0, 100); // Limpiamos y limitamos a 100 caracteres

        if (texto || node.tagName.toLowerCase() === 'input') {
            const currentAiId = aiIdCounter++;
            
            // EL TRUCO DE MAGIA: Le "tatuamos" un ID numérico al elemento real del HTML.
            // Cuando la IA decida qué hacer, nos enviará de vuelta este mismo número
            // y nosotros sabremos exactamente a qué elemento hacerle .click()
            node.setAttribute('data-ai-target', currentAiId);

            // Guardamos la versión simplificada para enviar al servidor
            elementosInteractivos.push({
                target_id: currentAiId,
                tag: node.tagName.toLowerCase(),
                tipo: node.getAttribute('type') || 'text',
                texto: texto
            });
        }
    }

    return elementosInteractivos;
}