import React, { Suspense, lazy } from "react";
import { BrowserRouter, Routes, Route, Navigate, useParams } from "react-router-dom";
import { ToastProvider } from "./components/ToastProvider";

const PortalLauncher = lazy(() => import("./pages/PortalLauncher"));
const CustomerPage = lazy(() => import("./pages/customer/CustomerPage"));
const CashierPage = lazy(() => import("./pages/cashier/CashierPage"));
const EmployeePage = lazy(() => import("./pages/employee/EmployeePage"));
const AdminPage = lazy(() => import("./pages/admin/AdminPage"));

function PageLoader() {
  return (
    <div className="min-h-screen bg-stone-50 flex flex-col items-center justify-center gap-3">
      <div className="w-10 h-10 border-4 border-stone-200 border-t-orange-600 rounded-full animate-spin" />
      <p className="text-xs font-bold text-stone-500">Memuat Rawon TM...</p>
    </div>
  );
}

function CustomerRoute() {
  const { branchName, tableNumber } = useParams();
  return <CustomerPage branchParam={branchName} tableParam={tableNumber} />;
}

function CashierRoute() {
  const { branchName } = useParams();
  return <CashierPage branchParam={branchName} />;
}

function EmployeeRoute() {
  const { branchName } = useParams();
  return <EmployeePage branchParam={branchName} />;
}

export default function App() {
  return (
    <ToastProvider>
      <BrowserRouter>
        <Suspense fallback={<PageLoader />}>
          <Routes>
            <Route path="/" element={<PortalLauncher autoRedirect />} />
            <Route path="/portal" element={<PortalLauncher />} />
            <Route path="/customer/:branchName?/:tableNumber?" element={<CustomerRoute />} />
            <Route path="/cashier/:branchName?" element={<CashierRoute />} />
            <Route path="/employee/:branchName?" element={<EmployeeRoute />} />
            <Route path="/admin" element={<AdminPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </BrowserRouter>
    </ToastProvider>
  );
}
