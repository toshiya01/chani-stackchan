// Looking through the camera: one photo goes to the OpenAI Responses API with the
// user's question, and the short answer comes back for Stack-chan to say.
// A photo leaves the device only when the user asks to look; neither the photo
// nor the answer is ever logged.

export const VISION_HOST = 'api.openai.com'
export const VISION_PATH = '/v1/responses'
export const PHOTO = Object.freeze({ width: 320, height: 240, imageType: 'rgb565be', quality: 70 })

export function visionRequest({ model, question, jpegBase64, apiKey }) {
  const asked = typeof question === 'string' && question.trim() ? question.trim().slice(0, 200) : '뭐가 보여?'
  return {
    method: 'POST',
    headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      model,
      store: false,
      max_output_tokens: 300,
      input: [
        {
          role: 'user',
          content: [
            {
              type: 'input_text',
              text: `작은 로봇의 카메라로 찍은 사진이야. 질문: ${asked} 보이는 것만 한국어 두 문장 이내로 대답해.`,
            },
            { type: 'input_image', image_url: `data:image/jpeg;base64,${jpegBase64}` },
          ],
        },
      ],
    }),
  }
}

// The text of the first output message; '' when the reply holds none.
export function visionAnswer(reply) {
  for (const item of Array.isArray(reply?.output) ? reply.output : [])
    for (const part of Array.isArray(item?.content) ? item.content : [])
      if (part?.type === 'output_text' && typeof part.text === 'string' && part.text.trim())
        return part.text.trim().slice(0, 400)
  return ''
}

// capture() resolves { buffer, width, height, close }, encode() makes the JPEG,
// base64() its text form and request() sends it. Resolves the answer, or '' on any failure.
export function createVision({ capture, encode, base64, request, settings, log = () => {} }) {
  // keep (optional) receives the JPEG, for the photo diary.
  return async function look(question, keep) {
    let frame
    try {
      frame = await capture(PHOTO)
      if (!frame) throw new Error('no frame')
      const jpeg = encode(frame.buffer, frame.width, frame.height, PHOTO.quality)
      keep?.(jpeg)
      frame.close?.()
      frame = undefined
      const answer = visionAnswer(
        await request(
          VISION_HOST,
          VISION_PATH,
          visionRequest({
            model: settings.backendModel ?? 'gpt-6-luna',
            question,
            jpegBase64: base64(jpeg),
            apiKey: settings.apiKey,
          }),
        ),
      )
      log(`[openai-live] look ${answer ? 'ok' : 'empty'} jpeg=${jpeg.byteLength}\n`)
      return answer
    } catch (error) {
      log(`[openai-live] look failed: ${error?.message || error?.name || 'no reply'}\n`)
      return ''
    } finally {
      frame?.close?.()
    }
  }
}
