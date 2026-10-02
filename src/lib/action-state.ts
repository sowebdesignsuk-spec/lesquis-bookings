/** Result returned by form Server Actions and shown inline by <ActionForm>. */
export interface ActionState {
  ok?: boolean;
  message?: string;
  /** Optional text staff may need to copy, e.g. a payment link. */
  copy?: string;
}
