import { useEffect, lazy, Suspense } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';

import { ConfigProvider, App as AntApp, Spin } from 'antd';
import { theme } from './theme/theme';
import { AuthProvider } from './context/AuthContext';
import { ProtectedRoute } from './components/common/ProtectedRoute';
import Navbar from './components/Navbar';
import Footer from './components/Footer';
import BuddyChatbot from './components/chat/BuddyChatbot';
import AnnouncementBanner from './components/AnnouncementBanner';

// Public pages
import Home from './components/Pages/Home';
const CourseListPage = lazy(() => import('./pages/courses/CourseListPage'));
const CourseDetailPage = lazy(() => import('./pages/courses/CourseDetailPage'));
const Events = lazy(() => import('./components/Pages/Events'));
const EventDetailPage = lazy(() => import('./pages/events/EventDetailPage'));
const AboutUs = lazy(() => import('./components/Pages/AboutUs'));
const Contact = lazy(() => import('./components/Pages/Contact'));
const JobListPage = lazy(() => import('./pages/careers/JobListPage'));
const JobDetailPage = lazy(() => import('./pages/careers/JobDetailPage'));
const CaseStudyListPage = lazy(() => import('./pages/portfolio/CaseStudyListPage'));
const CaseStudyDetailPage = lazy(() => import('./pages/portfolio/CaseStudyDetailPage'));

// Auth pages
const LoginPage = lazy(() => import('./pages/auth/LoginPage'));
const SignupPage = lazy(() => import('./pages/auth/SignupPage'));
const RegisterPage = lazy(() => import('./pages/auth/RegisterPage'));
const SetPasswordPage = lazy(() => import('./pages/auth/SetPasswordPage'));
const ProfilePage = lazy(() => import('./pages/auth/ProfilePage'));
const ForgotPasswordPage = lazy(() => import('./pages/auth/ForgotPasswordPage'));
const OAuthCallbackPage = lazy(() => import('./pages/auth/OAuthCallbackPage'));

// Programs
const ProgramListPage = lazy(() => import('./pages/programs/ProgramListPage'));
const ProgramDetailPage = lazy(() => import('./pages/programs/ProgramDetailPage'));
const TrainingPage = lazy(() => import('./pages/programs/TrainingPage'));
const InternshipPage = lazy(() => import('./pages/programs/InternshipPage'));
const FellowshipPage = lazy(() => import('./pages/programs/FellowshipPage'));
const CampusCrewPage = lazy(() => import('./pages/programs/CampusCrewPage'));
const CampusCrewRegistrationPage = lazy(() => import('./pages/programs/CampusCrewRegistrationPage'));


// Protected pages
const MyCoursesPage = lazy(() => import('./pages/courses/MyCoursesPage'));
const MyEventsPage = lazy(() => import('./pages/events/MyEventsPage'));
const MyApplicationsPage = lazy(() => import('./pages/careers/MyApplicationsPage'));

import { ErrorBoundary } from './components/common/ErrorBoundary';
const SkillQuiz = lazy(() => import('./components/quiz/SkillQuiz'));
const AlumniPage = lazy(() => import('./pages/alumni/AlumniPage'));
const ProjectDetailPage = lazy(() => import('./pages/alumni/ProjectDetailPage'));
const PrivacyPage = lazy(() => import('./pages/PrivacyPage'));
const TermsPage = lazy(() => import('./pages/TermsPage'));
const NotFoundPage = lazy(() => import('./pages/NotFoundPage'));
const CertificateVerification = lazy(() => import('./pages/CertificateVerification'));
const CertificateSearchPage = lazy(() => import('./pages/CertificateSearchPage'));
const AdminBackupPage = lazy(() => import('./pages/admin/AdminBackupPage'));

const ExternalAdminRedirect = () => {
  useEffect(() => {
    const adminUrl = import.meta.env.VITE_ADMIN_URL || 'http://localhost:8000/admin/';
    window.location.href = adminUrl;
  }, []);
  return null;
};

const App = () => {
  return (
    <ConfigProvider theme={theme.antd}>
      <AntApp>
        <Router>
          <AuthProvider>
            <div className="flex flex-col min-h-screen">
              <AnnouncementBanner />

              <Navbar />
              <div style={{ flex: 1 }}>
                <ErrorBoundary>
                  <Suspense fallback={<div style={{ textAlign: 'center', padding: 80 }}><Spin size="large" /></div>}>
                  <Routes>
                    {/* Public */}
                    <Route path="/" element={<Home />} />
                    <Route path="/courses" element={<CourseListPage />} />
                    <Route path="/allcourses" element={<CourseListPage />} />
                    <Route path="/courses/:slug" element={<CourseDetailPage />} />
                    <Route path="/stack/:id" element={<CourseDetailPage />} />
                    <Route path="/events" element={<Navigate to="/campus-crew" replace />} />
                    <Route path="/events/:slug" element={<EventDetailPage />} />

                    <Route path="/aboutus" element={<AboutUs />} />
                    <Route path="/contact" element={<Contact />} />
                    <Route path="/careers" element={<JobListPage />} />
                    <Route path="/careers/:slug" element={<JobDetailPage />} />
                    <Route path="/products" element={<CaseStudyListPage />} />
                    <Route path="/products/:slug" element={<CaseStudyDetailPage />} />
                    <Route path="/programs" element={<ProgramListPage />} />
                    <Route path="/programs/:slug" element={<ProgramDetailPage />} />
                    <Route path="/training" element={<TrainingPage />} />
                    <Route path="/internship" element={<InternshipPage />} />
                    <Route path="/fellowship" element={<FellowshipPage />} />
                    <Route path="/campus-crew" element={<CampusCrewPage />} />
                    <Route path="/campus-crew/register" element={<Navigate to="/campus-crew/register/student" replace />} />
                    <Route path="/campus-crew/register/:type" element={<CampusCrewRegistrationPage />} />



                    <Route path="/register" element={<RegisterPage />} />
                    <Route path="/quiz" element={<SkillQuiz />} />
                    <Route path="/alumni" element={<AlumniPage />} />
                    <Route path="/alumni/projects/:slug" element={<ProjectDetailPage />} />
                    <Route path="/certificate" element={<CertificateSearchPage />} />
                    <Route path="/verify/Certificate/:id" element={<CertificateVerification />} />

                    {/* Legal */}
                    <Route path="/privacy" element={<PrivacyPage />} />
                    <Route path="/terms" element={<TermsPage />} />

                    {/* Auth */}
                    <Route path="/signin" element={<LoginPage />} />
                    <Route path="/signup" element={<RegisterPage />} />
                    <Route path="/forgot-password" element={<ForgotPasswordPage />} />
                    <Route path="/set-password" element={<SetPasswordPage />} />
                    <Route path="/auth/callback" element={<OAuthCallbackPage />} />

                    {/* Protected */}
                    <Route path="/profile" element={<ProtectedRoute><ProfilePage /></ProtectedRoute>} />
                    <Route path="/my-courses" element={<ProtectedRoute><MyCoursesPage /></ProtectedRoute>} />
                    <Route path="/my-events" element={<ProtectedRoute><MyEventsPage /></ProtectedRoute>} />
                    <Route path="/my-applications" element={<ProtectedRoute><MyApplicationsPage /></ProtectedRoute>} />
                    <Route path="/dashboard/backups" element={<ProtectedRoute requiredRole="admin"><AdminBackupPage /></ProtectedRoute>} />
                    <Route path="/admin/*" element={<ExternalAdminRedirect />} />

                    {/* 404 */}
                    <Route path="*" element={<NotFoundPage />} />
                  </Routes>
                  </Suspense>
                </ErrorBoundary>
              </div>
              <Footer />
            </div>
          </AuthProvider>
          {/* Buddy AI Chatbot — globally available on all pages */}
          <BuddyChatbot />
        </Router>
      </AntApp>
    </ConfigProvider>
  );
};

export default App;
