import { IApiConfig, IApiRequest } from "./types";


export class ApiHandler {
    private config: IApiConfig;

    constructor(config: IApiConfig) {
        this.config = config;
    }

    async generateResponse(request: IApiRequest): Promise<ReadableStream> {
        try {
            const requestBody: Record<string, unknown> = {
                prompt: request.prompt,
                model: this.config.model,
                history: request.history ?? [],
            };

            if (request.maxTokens !== undefined) {
                requestBody['max_tokens'] = request.maxTokens;
            }
            if (request.temperature !== undefined) {
                requestBody['temperature'] = request.temperature;
            }

            const headers: Record<string, string> = {
                'Content-Type': 'application/json',
                'Accept': 'text/event-stream',
            };

            if (this.config.apiKey) {
                headers['Authorization'] = `Bearer ${this.config.apiKey}`;
            }

            const response = await fetch(`${this.config.baseUrl}/chat`, {
                method: 'POST',
                headers,
                body: JSON.stringify(requestBody),
            });

            if (!response.ok) {
                throw new Error(`API request failed: ${response.statusText} (${response.status})`);
            }

            return response.body as ReadableStream;
        } catch (error) {
            console.error('API request error details:', error);
            throw error;
        }
    }
}