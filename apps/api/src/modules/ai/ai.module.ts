import { Global, Module } from '@nestjs/common';
import { AiPort } from './ai.port';
import { AiHttpService } from './ai.http.service';

/**
 * Provides AiPort (bound to the HTTP adapter) app-wide. Global because several
 * feature modules depend on RAG/embeddings.
 */
@Global()
@Module({
  providers: [{ provide: AiPort, useClass: AiHttpService }],
  exports: [AiPort],
})
export class AiModule {}
