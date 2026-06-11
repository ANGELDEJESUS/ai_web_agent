chrome.action.onClicked.addListener(async (tab) => {
    // 1. Filtrar URLs restringidas
    if (!tab.url || tab.url.startsWith('chrome://') || tab.url.startsWith('edge://') || tab.url.startsWith('https://chrome.google.com/webstore')) {
        console.warn("El Agente IA no puede ejecutarse aquí.");
        return;
    }

    try {
        // 2. Intentamos comunicarnos primero
        await chrome.tabs.sendMessage(tab.id, { action: 'toggle_floating_ui' });
    } catch (error) {
        console.log("Content script no encontrado. Iniciando inyección en caliente...");
        
        try {
            // 3. Si falla, inyectamos el script programáticamente
            await chrome.scripting.executeScript({
                target: { tabId: tab.id },
                files: ['content.js']
            });
            
            console.log("Script inyectado. Reintentando comunicación...");
            
            // 4. Le damos un momento al DOM para asimilar el script y reintentamos
            setTimeout(async () => {
                await chrome.tabs.sendMessage(tab.id, { action: 'toggle_floating_ui' });
            }, 100);

        } catch (injectionError) {
            console.error("Fallo crítico al inyectar el agente:", injectionError);
        }
    }
});

// --- GESTOR DE COMUNICACIÓN WEBSOCKET (BACKEND) ---

let aiSocket = null;
const BACKEND_URL = "ws://localhost:8080/ai-agent";
// Simularemos un JWT por ahora. En producción, lo obtienes de tu endpoint de Login.
const SIMULATED_JWT = "6182d05a-9c7f-4681-a80b-9f940d8de2ad"; 

function connectToBackend() {
    if (aiSocket && aiSocket.readyState === WebSocket.OPEN) return;

    console.log("Intentando conectar al motor de IA...");
    aiSocket = new WebSocket(`${BACKEND_URL}?token=${SIMULATED_JWT}`);

    aiSocket.onopen = () => {
        console.log("✅ Conexión segura establecida con Spring Boot.");
    };

    aiSocket.onmessage = (event) => {
        try {
            const response = JSON.parse(event.data);
            
            if (response.event === 'execute_action') {
                console.log("IA ordenó una acción:", response.payload);
                // Le pasamos la orden de la IA a la pestaña activa para que ejecute el clic/escritura
                executeActionInActiveTab(response.payload);
            }
        } catch (error) {
            console.error("Error parseando respuesta del servidor:", error);
        }
    };

    aiSocket.onclose = (event) => {
        console.warn("⚠️ Conexión perdida con el servidor. Reintentando en 3s...");
        setTimeout(connectToBackend, 3000);
    };

    aiSocket.onerror = (error) => {
        console.error("❌ Error en el socket:", error);
    };
}

// Iniciar la conexión cuando la extensión se carga
connectToBackend();
// Modifica tu listener principal en background.js para atrapar 'send_to_ai'
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.action === 'send_to_ai') {
        if (!aiSocket || aiSocket.readyState !== WebSocket.OPEN) {
            console.error("El socket no está listo. Ignorando comando.");
            return;
        }

        const payload = {
            event: "user_command",
            payload: {
                voice_text: message.voiceText,
                dom_state: message.domState
            }
        };

        // Disparamos el JSON hacia Spring Boot
        aiSocket.send(JSON.stringify(payload));
        console.log("⬆️ Payload enviado al servidor con", message.domState.length, "nodos.");
    }
});