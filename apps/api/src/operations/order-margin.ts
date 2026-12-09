type Amount = { amountPaise: bigint };
export type OperatingCosts = { pickupPaise: bigint; returnPaise: bigint; gatewayPaise: bigint; otherPaise: bigint };
type MarginInput = {
  orderStatus: string;
  captures: (Amount & {provider: string})[];
  expected: bigint | null;
  tax: bigint | null;
  refunds: (Amount & {status: string})[];
  payout: bigint | null;
  costs: OperatingCosts | null;
};

export function calculateOrderMargin(input: MarginInput) {
  const captured = input.captures.reduce((sum, capture) => sum + capture.amountPaise, 0n);
  const refunded = input.refunds.filter(r => r.status === 'COMPLETED').reduce((sum, refund) => sum + refund.amountPaise, 0n);
  const openRefund = input.refunds.some(r => r.status === 'REQUESTED' || r.status === 'APPROVED');
  const costs = input.costs;
  const reason =
    input.orderStatus !== 'COMPLETED' ? 'Order is not completed' :
    input.captures.length !== 1 || captured <= 0n || captured !== input.expected || refunded > captured ? 'Payment needs reconciliation' :
    openRefund ? 'Refund is still open' :
    input.payout === null ? 'Prepare the tailor payout first' :
    input.tax === null || input.tax < 0n || input.tax > captured ? 'Tax needs reconciliation' :
    costs === null ? 'Record the actual costs first' : null;
  return {
    captured, refunded, reason,
    provider: input.captures.length === 1 ? input.captures[0]?.provider ?? null : null,
    margin: !reason && costs && input.payout !== null && input.tax !== null
      ? captured - refunded - input.tax - input.payout - costs.pickupPaise - costs.returnPaise - costs.gatewayPaise - costs.otherPaise
      : null
  };
}
