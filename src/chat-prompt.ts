import { ApiHandler } from "./api-handler";
import { EnvType, IMessage } from "./types";
import styles from './chat-prompt.css?inline';

class MessengerAIChatComponent extends HTMLElement {
  private input!: HTMLTextAreaElement;
  private display!: HTMLDivElement;
  private sendBtn!: HTMLButtonElement;
  private modelLabel!: HTMLSpanElement;
  private isResponding: boolean;
  private abortController: AbortController | null;
  private autoScroll: boolean;
  private apiHandler: ApiHandler | null;
  private environment!: EnvType;
  private conversationHistory: IMessage[];
  private isMinimized: boolean;
  private initialized: boolean;
  private readonly handleSendBound: () => void;
  private readonly handleScrollBound: () => void;

  static get observedAttributes() {
    return ['api-url', 'api-key', 'model', 'environment'];
  }

  constructor() {
    super();
    this.apiHandler = null;
    this.isResponding = false;
    this.abortController = null;
    this.autoScroll = true;
    this.conversationHistory = [];
    this.isMinimized = false;
    this.initialized = false;
    this.handleSendBound = () => this.handleSend();
    this.handleScrollBound = () => this.onScroll();

    this.attachShadow({ mode: 'open' });
    if (!this.shadowRoot) {
      console.error('Impossible de créer le composant sans Shadow DOM.');
      return;
    }

    this.shadowRoot.innerHTML = `
      <div class="messenger-ai-container">
        <div class="messenger-ai-window">
          <div class="messenger-ai-titlebar">
            <div class="messenger-ai-title-group">
              <div class="messenger-ai-title">Messenger AI</div>
              <span class="messenger-ai-model"></span>
            </div>
            <div class="messenger-ai-controls">
              <span class="minimize" title="Réduire">―</span>
              <span class="close" title="Effacer la conversation">✕</span>
            </div>
          </div>
          <div id="display" class="messenger-ai-chat-area"></div>
          <div class="messenger-ai-input-area">
            <textarea id="input" placeholder="Tapez votre message... (Entrée pour envoyer, Maj+Entrée pour un saut de ligne)"></textarea>
            <button id="send">Envoyer</button>
          </div>
        </div>
      </div>
    `;

    const styleEl = document.createElement('style');
    styleEl.textContent = styles;
    this.shadowRoot.insertBefore(styleEl, this.shadowRoot.firstChild);
  }

  connectedCallback() {
    const apiUrl = this.getAttribute('api-url');
    const apiKey = this.getAttribute('api-key');
    const model = this.getAttribute('model') || 'gemma:2b';
    this.environment = (this.getAttribute('environment') as EnvType) || 'production';

    if (apiUrl && apiKey) {
      this.apiHandler = new ApiHandler({
        baseUrl: apiUrl,
        apiKey: apiKey,
        model: model,
        environment: this.environment,
      });
    } else {
      console.error('API configuration missing');
    }

    this.initializeComponent();
  }

  attributeChangedCallback(name: string, _oldValue: string | null, newValue: string | null): void {
    if (!this.apiHandler) return;

    const apiUrl = name === 'api-url' ? newValue : this.getAttribute('api-url');
    const apiKey = name === 'api-key' ? newValue : this.getAttribute('api-key');
    const model = (name === 'model' ? newValue : this.getAttribute('model')) ?? 'gemma:2b';
    const environment = name === 'environment' ? newValue : this.getAttribute('environment');

    if (apiUrl && apiKey) {
      this.apiHandler = new ApiHandler({
        baseUrl: apiUrl,
        apiKey: apiKey,
        model: model,
        environment: (environment as EnvType) || 'production',
      });
    }

    if (name === 'model' && this.modelLabel && newValue) {
      this.modelLabel.textContent = newValue;
    }
  }

  private initializeComponent(): void {
    if (this.initialized) return;
    this.initialized = true;

    this.input = this.shadowRoot?.getElementById('input') as HTMLTextAreaElement;
    this.display = this.shadowRoot?.getElementById('display') as HTMLDivElement;
    this.sendBtn = this.shadowRoot?.getElementById('send') as HTMLButtonElement;
    this.modelLabel = this.shadowRoot?.querySelector('.messenger-ai-model') as HTMLSpanElement;

    const model = this.getAttribute('model') || 'gemma:2b';
    this.modelLabel.textContent = model;

    this.sendBtn.addEventListener('click', this.handleSendBound);
    this.input.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        this.handleSend();
      }
    });
    this.display.addEventListener('scroll', this.handleScrollBound);

    const minimizeBtn = this.shadowRoot?.querySelector('.minimize');
    const closeBtn = this.shadowRoot?.querySelector('.close');
    minimizeBtn?.addEventListener('click', () => this.toggleMinimize());
    closeBtn?.addEventListener('click', () => this.clearChat());
  }

  private onScroll(): void {
    const { scrollTop, scrollHeight, clientHeight } = this.display;
    this.autoScroll = scrollHeight - scrollTop - clientHeight < 50;
  }

  private toggleMinimize(): void {
    this.isMinimized = !this.isMinimized;
    this.shadowRoot?.querySelector('.messenger-ai-chat-area')?.classList.toggle('minimized', this.isMinimized);
    this.shadowRoot?.querySelector('.messenger-ai-input-area')?.classList.toggle('minimized', this.isMinimized);
  }

  private clearChat(): void {
    if (this.isResponding) {
      this.abortController?.abort();
      this.isResponding = false;
    }
    this.conversationHistory = [];
    if (this.display) {
      this.display.innerHTML = '';
    }
  }

  private getFormattedTime(): string {
    const now = new Date();
    return `${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')}:${now.getSeconds().toString().padStart(2, '0')}`;
  }

  private async handleSend(): Promise<void> {
    if (this.isResponding) {
      this.abortController?.abort();
      this.isResponding = false;
      this.sendBtn.textContent = 'Envoyer';
      this.sendBtn.classList.remove('cancel');
      this.input.disabled = false;
      return;
    }

    const promptText = this.input.value.trim();
    if (promptText === '') return;

    this.sendBtn.textContent = 'Arrêter';
    this.sendBtn.classList.add('cancel');
    this.input.disabled = true;

    this.addMessage(promptText, 'user-message');
    this.input.value = '';

    this.isResponding = true;
    this.abortController = new AbortController();
    this.showLoading();

    try {
      await this.buildResponse(promptText, this.abortController.signal);
    } catch (error: unknown) {
      if (error instanceof Error && error.name === 'AbortError') {
        const loadingElem = this.shadowRoot?.querySelector('.loading');
        if (loadingElem) loadingElem.remove();
        this.addMessage('Message interrompu.', 'ai-message');
      }
    } finally {
      this.isResponding = false;
      this.abortController = null;
      this.sendBtn.textContent = 'Envoyer';
      this.sendBtn.classList.remove('cancel');
      this.input.disabled = false;
      this.input.focus();
    }
  }

  private addMessage(message: string, type: string = ''): void {
    const containerElem = document.createElement('div');
    containerElem.className = `message-container ${type}-container`;

    const metadataElem = document.createElement('div');
    metadataElem.className = 'message-metadata';

    const senderElem = document.createElement('span');
    senderElem.className = 'message-sender';
    senderElem.textContent = type === 'user-message' ? 'Vous' : 'AI';

    const timeElem = document.createElement('span');
    timeElem.className = 'message-time';
    timeElem.textContent = this.getFormattedTime();

    metadataElem.appendChild(senderElem);
    metadataElem.appendChild(timeElem);

    const messageElem = document.createElement('div');
    messageElem.className = `message ${type}`;
    messageElem.innerHTML = this.formatText(message);

    containerElem.appendChild(metadataElem);
    containerElem.appendChild(messageElem);
    this.display.appendChild(containerElem);

    if (this.autoScroll) {
      this.display.scrollTop = this.display.scrollHeight;
    }
  }

  private showLoading(): void {
    const loadingElem = document.createElement('div');
    loadingElem.className = 'message loading';
    loadingElem.innerHTML = '<span class="dot">.</span><span class="dot">.</span><span class="dot">.</span>';
    this.display.appendChild(loadingElem);
    if (this.autoScroll) {
      this.display.scrollTop = this.display.scrollHeight;
    }
  }

  private async buildResponse(prompt: string, signal: AbortSignal): Promise<void> {
    const loading = this.shadowRoot?.querySelector('.loading');
    if (loading) loading.remove();

    if (!this.apiHandler) {
      this.addMessage('Erreur : configuration API manquante.', 'ai-message');
      return;
    }

    const containerElem = document.createElement('div');
    containerElem.className = 'message-container ai-message-container';

    const metadataElem = document.createElement('div');
    metadataElem.className = 'message-metadata';

    const senderElem = document.createElement('span');
    senderElem.className = 'message-sender';
    senderElem.textContent = 'AI';

    const timeElem = document.createElement('span');
    timeElem.className = 'message-time';
    timeElem.textContent = this.getFormattedTime();

    metadataElem.appendChild(senderElem);
    metadataElem.appendChild(timeElem);
    containerElem.appendChild(metadataElem);

    const messageElem = document.createElement('div');
    messageElem.className = 'message ai-message';
    containerElem.appendChild(messageElem);

    this.display.appendChild(containerElem);

    try {
      const response = (this.environment === 'development')
        ? this.generateDemoResponse(prompt)
        : await this.apiHandler.generateResponse({
            prompt: prompt,
            history: this.conversationHistory,
            maxTokens: 2000,
            temperature: 0.7,
          }) as ReadableStream | string | { content: string };

      if (!response) {
        throw new Error('Response is null');
      }

      let fullResponseText = '';

      if (response instanceof ReadableStream) {
        const reader = response.getReader();
        const decoder = new TextDecoder();

        while (true) {
          const { done, value } = await reader.read();
          if (done || signal.aborted) break;

          const chunk = decoder.decode(value);
          const lines = chunk.split('\n').filter(line => line.trim() !== '');

          for (const line of lines) {
            if (line.startsWith('data: ')) {
              const data = line.slice(6);
              if (data === '[DONE]') continue;

              try {
                const parsed = JSON.parse(data);
                if (parsed && typeof parsed.content === 'string') {
                  fullResponseText += parsed.content;
                  messageElem.innerHTML = this.formatText(fullResponseText);

                  if (this.autoScroll) {
                    this.display.scrollTo({ top: this.display.scrollHeight, behavior: 'smooth' });
                  }
                }
              } catch (e) {
                console.error('Parse error:', e);
              }
            }
          }
        }
      } else if (typeof response === 'string') {
        fullResponseText = response;
        messageElem.innerHTML = this.formatText(response);
      } else if (response.content) {
        fullResponseText = response.content;
        messageElem.innerHTML = this.formatText(response.content);
      } else {
        throw new Error('Unexpected response format');
      }

      if (fullResponseText && !signal.aborted) {
        this.conversationHistory.push({ role: 'user', content: prompt });
        this.conversationHistory.push({ role: 'assistant', content: fullResponseText });
      }
    } catch (error: unknown) {
      if (error instanceof Error && error.name === 'AbortError') {
        throw error;
      }
      console.error('Stream error:', error);
      const errorMessage = error instanceof Error ? error.message : 'Erreur inconnue';
      messageElem.innerHTML = `<span class="error-message">⚠️ Une erreur est survenue : ${errorMessage}</span>`;
    }
  }

  private formatText(text: string): string {
    // Escape HTML to prevent XSS
    const escaped = text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

    // Fenced code blocks (```lang\ncode\n```)
    let formatted = escaped.replace(/```(?:\w*)\n?([\s\S]*?)```/g, (_match, code: string) => {
      return `<pre><code>${code.trim()}</code></pre>`;
    });

    // Inline code (`code`)
    formatted = formatted.replace(/`([^`]+)`/g, '<code>$1</code>');

    // Bold (**text**)
    formatted = formatted.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');

    // Italic (*text*)
    formatted = formatted.replace(/\*(.*?)\*/g, '<em>$1</em>');

    // Bullet points (- item or • item)
    formatted = formatted.replace(/^[-•]\s*(.*?)$/gm, '• $1');

    // Newlines to <br> (skip inside pre blocks)
    formatted = formatted.replace(/\n/g, '<br>');

    return formatted;
  }

  private generateDemoResponse(prompt: string): string {
    if (['bonjour', 'hi', 'hello', 'dear', 'salut'].includes(prompt.toLowerCase())) {
      return `Bonjour ! 👋\n\nJe suis votre assistant IA. Comment puis-je vous aider aujourd'hui ?\n\nVous pouvez me poser des questions ou simplement discuter. Je suis là pour :\n\n- Vous aider à trouver des informations\n- Répondre à vos questions\n- Avoir des conversations enrichissantes\n- Vous assister sur divers sujets\n\nDe quoi souhaitez-vous parler ?`;
    }

    return `En réponse à votre question "${prompt}", voici une analyse détaillée.\n\n**1. Contexte historique**\n\nCe sujet a émergé dans les années 1990 avec l'avènement de nouvelles technologies. Les premières recherches ont montré des résultats prometteurs, mais c'est au début des années 2000 que les grandes avancées ont eu lieu.\n\n**2. État actuel des connaissances**\n\nLes études récentes montrent une évolution significative. Les chercheurs ont identifié plusieurs facteurs clés qui influencent les résultats observés.\n\n**3. Applications pratiques**\n\nDans le monde réel, ces concepts trouvent de nombreuses applications :\n\n- Optimisation des processus existants\n- Développement de nouvelles méthodologies\n- Amélioration des performances systémiques\n- Intégration dans les workflows modernes\n\n**4. Recommandations**\n\nBasé sur ces éléments, je suggère :\n\na) Une approche progressive de la mise en œuvre\nb) Une surveillance constante des résultats\nc) Une adaptation continue aux nouvelles découvertes\n\nAvez-vous des questions spécifiques sur ce sujet ?`;
  }

  disconnectedCallback(): void {
    this.sendBtn?.removeEventListener('click', this.handleSendBound);
    this.display?.removeEventListener('scroll', this.handleScrollBound);
    this.initialized = false;
  }
}

customElements.define('messenger-ai-chat', MessengerAIChatComponent);
