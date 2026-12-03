const TOPIC_LABELS = {
  delivery: "Доставка",
  pricing: "Цена и стоимость",
  other: "Другое",
};

export const MANUAL_REVIEW_MESSAGE =
  "Модель не смогла разобрать заявку: тема и черновик не сформированы. " +
  "Разберите заявку вручную и отправьте ответ клиенту сами.";

export const INVALID_INPUT_MESSAGE =
  "Текст заявки пустой или некорректный. Проверьте ввод и попробуйте снова.";

export const NETWORK_ERROR_MESSAGE =
  "Сервер недоступен. Черновик не сформирован — разберите заявку вручную.";

export function renderTriage(payload) {
  const isReady =
    payload !== null &&
    typeof payload === "object" &&
    payload.status === "ready" &&
    typeof payload.topic === "string" &&
    typeof payload.draft === "string" &&
    payload.draft.trim().length > 0;

  if (isReady) {
    return {
      mode: "ready",
      topic: TOPIC_LABELS[payload.topic] ?? payload.topic,
      topicCode: payload.topic,
      draft: payload.draft.trim(),
      message: "",
      clearDraft: false,
    };
  }

  return {
    mode: "manual_review",
    topic: null,
    topicCode: null,
    draft: "",
    message: MANUAL_REVIEW_MESSAGE,
    clearDraft: true,
  };
}
