export type CreateSubscriptionSetupInput = {
  merchantSubscriptionId: string;
  maxAmountInPaise: number;
  frequency: "MONTHLY";
  redirectUrl: string;
  callbackUrl: string;
};

export type ExecuteSubscriptionTransactionInput = {
  merchantSubscriptionId: string;
  merchantTransactionId: string;
  amountInPaise: number;
};

export type PhonePeInitiateResult = {
  success: boolean;
  redirectUrl: string;
  raw: unknown;
};

