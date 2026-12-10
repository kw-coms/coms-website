// Ties an input to the message that explains its error: the input is flagged invalid and points
// at the element (`errorId`) that shows the message, which is the one place it is announced.
export function fieldErrorProps(invalid: boolean, errorId: string, hintId?: string) {
  const describedBy = [invalid ? errorId : '', hintId ?? ''].filter(Boolean).join(' ')
  return {
    'aria-invalid': invalid ? true : undefined,
    'aria-describedby': describedBy || undefined,
  }
}
