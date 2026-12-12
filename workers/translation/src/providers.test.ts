import { describe, expect, test } from 'bun:test';
import { isAppError } from '@ramassa/shared/errors';
import type { TranslationProvider } from '@ramassa/shared/translation';
import {
  createClaudeTranslationProvider,
  createDeepLTranslationProvider,
  createHybridTranslationProvider,
  createMockTranslationProvider,
} from './providers';

async function expectContract(provider: TranslationProvider): Promise<void> {
  const result = await provider.translate({
    text: 'Entrenament cancel·lat',
    from: 'ca',
    to: ['es', 'en', 'ar', 'fa'],
  });
  expect(Object.keys(result.translations).sort()).toEqual(['ar', 'en', 'es', 'fa']);
  expect(Object.values(result.translations).every((value) => value.length > 0)).toBe(true);
  expect(result.usage.estimatedCostUsd).toBeGreaterThanOrEqual(0);
}

describe('translation provider contract', () => {
  test('the deterministic mock conforms without credentials or a network', async () => {
    const provider = createMockTranslationProvider();
    await expectContract(provider);
    expect(
      (await provider.translate({ text: 'Hola', from: 'ca', to: ['en'] })).translations,
    ).toEqual({ en: '[en] Hola' });
  });

  test('DeepL translates Persian directly now that the provider supports it', async () => {
    const requestedTargets: string[] = [];
    const provider = createDeepLTranslationProvider({
      apiKey: 'deepl-key',
      costPerMillionCharactersUsd: 20,
      fetchImplementation: async (_input, init) => {
        const body = JSON.parse(String(init?.body)) as { target_lang: string };
        requestedTargets.push(body.target_lang);
        return Response.json({
          translations: [{ detected_source_language: 'CA', text: 'ترجمه', billed_characters: 20 }],
        });
      },
    });

    const result = await provider.translate({ text: 'Text', from: 'ca', to: ['fa'] });
    expect(requestedTargets).toEqual(['FA']);
    expect(result.translations).toEqual({ fa: 'ترجمه' });
    expect(result.usage.estimatedCostUsd).toBe(0.0004);
  });

  test('DeepL is asked for the billed characters its reply must carry', async () => {
    let requestBody: Record<string, unknown> = {};
    const provider = createDeepLTranslationProvider({
      apiKey: 'deepl-key:fx',
      costPerMillionCharactersUsd: 0,
      fetchImplementation: async (_input, init) => {
        requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return Response.json({
          translations: [{ detected_source_language: 'CA', text: 'Hola', billed_characters: 4 }],
        });
      },
    });

    await provider.translate({ text: 'Hola', from: 'ca', to: ['es'] });
    expect(requestBody.show_billed_characters).toBe(true);
  });

  test('DeepL gets plain English as a source and British English as a target', async () => {
    const requestedPairs: { source_lang: string; target_lang: string }[] = [];
    const provider = createDeepLTranslationProvider({
      apiKey: 'deepl-key',
      costPerMillionCharactersUsd: 0,
      fetchImplementation: async (_input, init) => {
        const body = JSON.parse(String(init?.body)) as { source_lang: string; target_lang: string };
        requestedPairs.push({ source_lang: body.source_lang, target_lang: body.target_lang });
        return Response.json({
          translations: [{ detected_source_language: 'EN', text: 'Hola', billed_characters: 2 }],
        });
      },
    });

    await provider.translate({ text: 'Hi', from: 'en', to: ['ca'] });
    await provider.translate({ text: 'Hola', from: 'ca', to: ['en'] });
    expect(requestedPairs).toEqual([
      { source_lang: 'EN', target_lang: 'CA' },
      { source_lang: 'CA', target_lang: 'EN-GB' },
    ]);
  });

  test('DeepL gets the same code for the other five languages as source and as target', async () => {
    const requestedPairs: { source_lang: string; target_lang: string }[] = [];
    const provider = createDeepLTranslationProvider({
      apiKey: 'deepl-key',
      costPerMillionCharactersUsd: 0,
      fetchImplementation: async (_input, init) => {
        const body = JSON.parse(String(init?.body)) as { source_lang: string; target_lang: string };
        requestedPairs.push({ source_lang: body.source_lang, target_lang: body.target_lang });
        return Response.json({
          translations: [{ detected_source_language: 'XX', text: 'Text', billed_characters: 4 }],
        });
      },
    });

    const expectedCodes = { ca: 'CA', es: 'ES', fr: 'FR', ar: 'AR', fa: 'FA' } as const;
    for (const [language, code] of Object.entries(expectedCodes)) {
      requestedPairs.length = 0;
      const source = language as keyof typeof expectedCodes;
      const otherTarget = source === 'ca' ? 'es' : 'ca';
      await provider.translate({ text: 'Text', from: source, to: [otherTarget] });
      await provider.translate({ text: 'Text', from: otherTarget, to: [source] });
      expect(requestedPairs).toEqual([
        { source_lang: code, target_lang: expectedCodes[otherTarget] },
        { source_lang: expectedCodes[otherTarget], target_lang: code },
      ]);
    }
  });

  test('a DeepL refusal names the HTTP status in its message', async () => {
    const provider = createDeepLTranslationProvider({
      apiKey: 'deepl-key',
      costPerMillionCharactersUsd: 0,
      fetchImplementation: async () => new Response('Bad request', { status: 400 }),
    });

    try {
      await provider.translate({ text: 'Text', from: 'ca', to: ['es'] });
      throw new Error('expected translation to fail');
    } catch (error) {
      expect(isAppError(error) && error.code).toBe('TRANSLATION-1');
      expect(error instanceof Error && error.message).toBe(
        'DeepL refused the translation request (HTTP 400)',
      );
    }
  });

  test("every DeepL request says the team is a women's team, in the source language", async () => {
    const requestBodies: Record<string, unknown>[] = [];
    const provider = createDeepLTranslationProvider({
      apiKey: 'deepl-key:fx',
      costPerMillionCharactersUsd: 0,
      fetchImplementation: async (_input, init) => {
        requestBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        return Response.json({
          translations: [{ detected_source_language: 'CA', text: 'Text', billed_characters: 4 }],
        });
      },
    });

    await provider.translate({ text: 'Les companyes', from: 'ca', to: ['es', 'fr', 'en'] });
    expect(requestBodies).toHaveLength(3);
    for (const body of requestBodies) {
      expect(body.context).toBe(
        "Text de l'app d'un equip de futbol femení. L'escriuen i el llegeixen les dones de l'equip: les jugadores i les seves companyes.",
      );
      const instructions = body.custom_instructions as string[];
      expect(instructions.length).toBeGreaterThan(0);
      expect(instructions.length).toBeLessThanOrEqual(10);
      expect(instructions.every((instruction) => instruction.length <= 300)).toBe(true);
      expect(instructions.join(' ')).toContain('feminine');
    }

    // Each source language gets a context written in that language.
    const contexts = new Set<unknown>();
    for (const source of ['ca', 'es', 'en', 'fr', 'ar', 'fa'] as const) {
      requestBodies.length = 0;
      await provider.translate({ text: 'Text', from: source, to: [source === 'ca' ? 'es' : 'ca'] });
      expect(typeof requestBodies[0]?.context).toBe('string');
      contexts.add(requestBodies[0]?.context);
    }
    expect(contexts.size).toBe(6);
  });

  test('a DeepL refusal of the custom instructions still translates, with the context alone', async () => {
    for (const refusedStatus of [400, 403]) {
      const requestBodies: Record<string, unknown>[] = [];
      const warnings: { message: string; context: unknown }[] = [];
      const provider = createDeepLTranslationProvider({
        apiKey: 'deepl-key:fx',
        costPerMillionCharactersUsd: 0,
        logger: { warn: (message, context) => warnings.push({ message, context }) },
        fetchImplementation: async (_input, init) => {
          const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
          requestBodies.push(body);
          if ('custom_instructions' in body) {
            return Response.json({ message: 'Bad request' }, { status: refusedStatus });
          }
          return Response.json({
            translations: [
              { detected_source_language: 'CA', text: 'Las compañeras', billed_characters: 13 },
            ],
          });
        },
      });

      const result = await provider.translate({ text: 'Les companyes', from: 'ca', to: ['es'] });
      expect(result.translations).toEqual({ es: 'Las compañeras' });
      expect(requestBodies).toHaveLength(2);
      expect(requestBodies[0]?.custom_instructions).toBeDefined();
      expect(requestBodies[1]?.custom_instructions).toBeUndefined();
      expect(requestBodies[1]?.context).toBe(requestBodies[0]?.context);
      expect(requestBodies[1]?.source_lang).toBe('CA');
      expect(requestBodies[1]?.target_lang).toBe('ES');

      // One trace with the status and the target language, and nothing else.
      expect(warnings).toEqual([
        {
          message: `DeepL refused the custom instructions (HTTP ${refusedStatus}). Translated again with the context alone.`,
          context: { status: refusedStatus, targetLanguage: 'es' },
        },
      ]);
      const trace = JSON.stringify(warnings);
      expect(trace).not.toContain('Les companyes');
      expect(trace).not.toContain('deepl-key');
      expect(trace).not.toContain(String(requestBodies[0]?.context));
    }
  });

  test('no trace is written when DeepL accepts the custom instructions', async () => {
    const warnings: unknown[] = [];
    const provider = createDeepLTranslationProvider({
      apiKey: 'deepl-key',
      costPerMillionCharactersUsd: 0,
      logger: { warn: (...entry) => warnings.push(entry) },
      fetchImplementation: async () =>
        Response.json({
          translations: [{ detected_source_language: 'CA', text: 'Hola', billed_characters: 4 }],
        }),
    });

    await provider.translate({ text: 'Hola', from: 'ca', to: ['es', 'fr'] });
    expect(warnings).toEqual([]);
  });

  test('DeepL is asked only once when it accepts the custom instructions or fails otherwise', async () => {
    for (const status of [200, 429, 456, 500]) {
      let requestCount = 0;
      const provider = createDeepLTranslationProvider({
        apiKey: 'deepl-key',
        costPerMillionCharactersUsd: 0,
        fetchImplementation: async () => {
          requestCount += 1;
          return status === 200
            ? Response.json({
                translations: [
                  { detected_source_language: 'CA', text: 'Hola', billed_characters: 4 },
                ],
              })
            : new Response('Refused', { status });
        },
      });

      await provider.translate({ text: 'Hola', from: 'ca', to: ['es'] }).catch(() => undefined);
      expect(requestCount).toBe(1);
    }
  });

  test("English keeps its DeepL codes with the women's team context added", async () => {
    const requestBodies: Record<string, unknown>[] = [];
    const provider = createDeepLTranslationProvider({
      apiKey: 'deepl-key',
      costPerMillionCharactersUsd: 0,
      fetchImplementation: async (_input, init) => {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        requestBodies.push(body);
        if ('custom_instructions' in body) {
          return new Response('Bad request', { status: 400 });
        }
        return Response.json({
          translations: [{ detected_source_language: 'EN', text: 'Text', billed_characters: 4 }],
        });
      },
    });

    await provider.translate({ text: 'Teammates', from: 'en', to: ['es'] });
    await provider.translate({ text: 'Companyes', from: 'ca', to: ['en'] });
    expect(requestBodies.map((body) => [body.source_lang, body.target_lang])).toEqual([
      ['EN', 'ES'],
      ['EN', 'ES'],
      ['CA', 'EN-GB'],
      ['CA', 'EN-GB'],
    ]);
  });

  test('the optional hybrid routes only configured fallback languages to Claude', async () => {
    const deepLTargets: string[][] = [];
    const claudeTargets: string[][] = [];
    const provider = createHybridTranslationProvider({
      deepL: {
        name: 'deepl',
        translate: async (request) => {
          deepLTargets.push([...request.to]);
          return {
            translations: Object.fromEntries(
              request.to.map((language) => [language, `d:${language}`]),
            ),
            usage: { provider: 'deepl', inputUnits: 4, outputUnits: 0, estimatedCostUsd: 0 },
          };
        },
      },
      claude: {
        name: 'claude',
        translate: async (request) => {
          claudeTargets.push([...request.to]);
          return {
            translations: Object.fromEntries(
              request.to.map((language) => [language, `c:${language}`]),
            ),
            usage: { provider: 'claude', inputUnits: 1, outputUnits: 1, estimatedCostUsd: 0 },
          };
        },
      },
      claudeLanguages: ['fa'],
    });

    const result = await provider.translate({ text: 'Text', from: 'ca', to: ['es', 'fa'] });
    expect(deepLTargets).toEqual([['es']]);
    expect(claudeTargets).toEqual([['fa']]);
    expect(result.translations).toEqual({ es: 'd:es', fa: 'c:fa' });
  });
});

describe('provider response validation', () => {
  test('a malformed DeepL response fails typed and returns no partial content', async () => {
    const provider = createDeepLTranslationProvider({
      apiKey: 'deepl-key',
      costPerMillionCharactersUsd: 0,
      fetchImplementation: async () => Response.json({ translations: [{ text: '' }] }),
    });

    try {
      await provider.translate({ text: 'Text', from: 'ca', to: ['es'] });
      throw new Error('expected translation to fail');
    } catch (error) {
      expect(isAppError(error) && error.code).toBe('TRANSLATION-2');
    }
  });

  test("the Claude request says the team is a women's team and asks for the feminine", async () => {
    let requestBody: Record<string, unknown> = {};
    const provider = createClaudeTranslationProvider({
      apiKey: 'claude-key',
      model: 'claude-haiku-4-5-20251001',
      inputCostPerMillionTokensUsd: 1,
      outputCostPerMillionTokensUsd: 5,
      fetchImplementation: async (_input, init) => {
        requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return Response.json({
          content: [{ type: 'text', text: '{"es":"Las compañeras"}' }],
          usage: { input_tokens: 100, output_tokens: 20 },
        });
      },
    });

    await provider.translate({ text: 'Les companyes', from: 'ca', to: ['es'] });
    const system = String(requestBody.system);
    expect(system).toContain("women's football team");
    expect(system).toContain('A feminine form in the source stays feminine in the translation.');
    expect(system).toContain(
      'When the source is gender neutral and the target language must choose a gender for a group of people, choose the feminine form.',
    );
    expect(system).toContain('Preserve names, dates, formatting, tone, and meaning.');
    expect(system).toContain('Return only the requested JSON object.');
    expect(requestBody.messages).toEqual([
      { role: 'user', content: JSON.stringify({ from: 'ca', to: ['es'], text: 'Les companyes' }) },
    ]);
  });

  test('Claude structured output is parsed and costed without logging content', async () => {
    const provider = createClaudeTranslationProvider({
      apiKey: 'claude-key',
      model: 'claude-haiku-4-5-20251001',
      inputCostPerMillionTokensUsd: 1,
      outputCostPerMillionTokensUsd: 5,
      fetchImplementation: async () =>
        Response.json({
          content: [{ type: 'text', text: '{"fa":"تمرین لغو شد"}' }],
          usage: { input_tokens: 100, output_tokens: 20 },
        }),
    });

    const result = await provider.translate({
      text: 'Entrenament cancel·lat',
      from: 'ca',
      to: ['fa'],
    });
    expect(result.translations).toEqual({ fa: 'تمرین لغو شد' });
    expect(result.usage.estimatedCostUsd).toBe(0.0002);
  });
});
