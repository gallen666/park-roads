export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
export const unauthorized = () => new ApiError(401, 'login_required', '请重新登录园区云档案。');
export const invalid = message => new ApiError(400, 'invalid_input', message);
const tooLarge = limit => new ApiError(413, 'too_large', limit>4096?'单份云端档案上限为 8 MiB。':'账号请求内容过大。');

export async function readBody(request, limit) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type') || ''))
    throw new ApiError(415, 'json_required', '请提交 JSON 格式的数据。');
  if (Number(request.headers.get('Content-Length')) > limit) throw tooLarge(limit);
  if (!request.body) throw invalid('提交内容为空。');
  const reader = request.body.getReader();
  const decoder = new TextDecoder('utf-8', {fatal:true});
  let bytes = 0, text = '';
  try {
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > limit) {
        await reader.cancel();
        throw tooLarge(limit);
      }
      text += decoder.decode(value, {stream:true});
    }
    const data = JSON.parse(text + decoder.decode());
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw invalid('需要一个有效的 JSON 对象。');
    return data;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw invalid('无法读取提交的 JSON。');
  } finally {
    reader.releaseLock();
  }
}

export const hex = bytes => Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2, '0')).join('');
export const fromHex = value => Uint8Array.from(value.match(/../g), byte => parseInt(byte,16));
export const digest = async value => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
