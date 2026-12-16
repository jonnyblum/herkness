import React, { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer } from "recharts";
import { TrendingUp, DollarSign } from "lucide-react";
import _ from "lodash";

const data = [
  { month: "Jul", revenue: 4200 }, { month: "Aug", revenue: 5100 }, { month: "Sep", revenue: 4800 },
  { month: "Oct", revenue: 6200 }, { month: "Nov", revenue: 7100 },
];

export default function SalesDashboard() {
  const [view, setView] = useState("chart");
  const total = _.sumBy(data, "revenue");
  return (
    <div className="min-h-screen bg-slate-50 p-8">
      <h1 className="text-3xl font-bold tracking-tight mb-6 flex items-center gap-2"><TrendingUp className="h-7 w-7 text-emerald-600" /> Sales overview</h1>
      <div className="grid grid-cols-3 gap-4 mb-6">
        <Card><CardHeader><CardTitle className="text-sm text-muted-foreground flex items-center gap-1"><DollarSign className="h-4 w-4" />Revenue</CardTitle></CardHeader><CardContent><p className="text-2xl font-semibold">${total.toLocaleString()}</p></CardContent></Card>
        <Card><CardHeader><CardTitle className="text-sm text-muted-foreground">Best month</CardTitle></CardHeader><CardContent><p className="text-2xl font-semibold">{_.maxBy(data, "revenue").month}</p></CardContent></Card>
        <Card><CardHeader><CardTitle className="text-sm text-muted-foreground">Months</CardTitle></CardHeader><CardContent><p className="text-2xl font-semibold">{data.length}</p></CardContent></Card>
      </div>
      <Tabs value={view} onValueChange={setView}>
        <TabsList><TabsTrigger value="chart">Chart</TabsTrigger><TabsTrigger value="table">Table</TabsTrigger></TabsList>
        <TabsContent value="chart"><Card><CardContent className="h-72 pt-6">
          <ResponsiveContainer width="100%" height="100%"><BarChart data={data}><XAxis dataKey="month" /><YAxis /><Tooltip /><Bar dataKey="revenue" fill="#059669" radius={[6, 6, 0, 0]} /></BarChart></ResponsiveContainer>
        </CardContent></Card></TabsContent>
        <TabsContent value="table"><Card><CardContent className="pt-6"><table className="w-full text-sm"><tbody>{data.map(d => <tr key={d.month} className="border-b"><td className="py-2">{d.month}</td><td className="text-right">${d.revenue}</td></tr>)}</tbody></table></CardContent></Card></TabsContent>
      </Tabs>
      <Button className="mt-6" onClick={() => setView(view === "chart" ? "table" : "chart")}>Switch view</Button>
    </div>
  );
}
