import * as Primitive from '@ui-sdk/react/collapsible';

function Collapsible({ ...props }: React.ComponentProps<typeof Primitive.Collapsible>) {
  return <Primitive.Collapsible data-slot="collapsible" {...props} />;
}

function CollapsibleTrigger({
  ...props
}: React.ComponentProps<typeof Primitive.CollapsibleTrigger>) {
  return <Primitive.CollapsibleTrigger data-slot="collapsible-trigger" {...props} />;
}

function CollapsibleContent({ ...props }: React.ComponentProps<typeof Primitive.CollapsiblePanel>) {
  return <Primitive.CollapsiblePanel data-slot="collapsible-content" {...props} />;
}

export { Collapsible, CollapsibleTrigger, CollapsibleContent };
