"use client";

import { Button } from "@/components/ui/button";

export const PrintButton = () => <Button type="button" onClick={() => window.print()}>Print</Button>;
