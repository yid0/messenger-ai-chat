export type EnvType = 'development' | 'production';

export interface IMessage {
    role: 'user' | 'assistant';
    content: string;
}

export interface IApiConfig {
    baseUrl: string;
    apiKey: string;
    model: string;
    environment: EnvType;
}

export interface IApiRequest {
    prompt: string;
    history?: IMessage[];
    model?: string;
    maxTokens?: number;
    temperature?: number;
}