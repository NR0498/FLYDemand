import { lazy, Suspense } from "react";
import { Link, Route, Routes, useLocation } from "react-router-dom";
import ErrorBoundary from "./components/ErrorBoundary";
import Layout from "./components/Layout";
import { Loading } from "./components/ui";
import { RequireAuth } from "./lib/auth";
import Home from "./pages/Home";

// Heavier pages (maps, many charts) load on demand.
const LiveMap = lazy(() => import("./pages/LiveMap"));
const RoutesPage = lazy(() => import("./pages/Routes"));
const RouteDetail = lazy(() => import("./pages/RouteDetail"));
const Countries = lazy(() => import("./pages/Countries"));
const CountryDetail = lazy(() => import("./pages/CountryDetail"));
const Analytics = lazy(() => import("./pages/Analytics"));
const Predictor = lazy(() => import("./pages/Predictor"));
const Insights = lazy(() => import("./pages/Insights"));
const Account = lazy(() => import("./pages/Account"));
const About = lazy(() => import("./pages/About"));
const Project = lazy(() => import("./pages/Project"));
const Login = lazy(() => import("./pages/Auth").then((m) => ({ default: m.Login })));
const Register = lazy(() => import("./pages/Auth").then((m) => ({ default: m.Register })));

function NotFound() {
  return (
    <div className="page container" style={{ textAlign: "center" }}>
      <h1 className="gradient-text">404</h1>
      <p className="muted" style={{ margin: "12px 0 24px" }}>This flight path doesn't exist.</p>
      <Link to="/" className="btn btn-primary">Back to overview</Link>
    </div>
  );
}

export default function App() {
  const loc = useLocation();
  return (
    <Layout>
      <ErrorBoundary key={loc.pathname}>
      <Suspense fallback={<div className="page container"><Loading height={400} /></div>}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/live" element={<LiveMap />} />
          <Route path="/routes" element={<RoutesPage />} />
          <Route path="/routes/:route" element={<RouteDetail />} />
          <Route path="/countries" element={<Countries />} />
          <Route path="/countries/:iso2" element={<CountryDetail />} />
          <Route path="/analytics" element={<Analytics />} />
          <Route path="/predict" element={<Predictor />} />
          <Route path="/insights" element={<Insights />} />
          <Route path="/about" element={<About />} />
          <Route path="/project" element={<Project />} />
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/account" element={<RequireAuth><Account /></RequireAuth>} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
      </ErrorBoundary>
    </Layout>
  );
}
