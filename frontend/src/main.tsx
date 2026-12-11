import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import "./index.css";
import Landing from "./pages/Landing";
import Login from "./pages/Login";
import StudentEnter from "./pages/StudentEnter";
import Join from "./pages/Join";
import StudentHome from "./pages/Student";
import StudentLesson from "./pages/StudentLesson";
import StudentMessages from "./pages/StudentMessages";
import StudentSettings from "./pages/StudentSettings";
import StudentClassRoom from "./pages/StudentClassRoom";
import StudentClassHomework from "./pages/StudentClassHomework";
import StudentLayout from "./components/student/StudentLayout";
import ClassBoard from "./pages/ClassBoard";
import Dashboard from "./pages/teacher/Dashboard";
import TeacherLayout from "./pages/teacher/Layout";
import Applications from "./pages/teacher/Applications";
import Messages from "./pages/teacher/Messages";
import Courses from "./pages/teacher/Courses";
import CourseDetail from "./pages/teacher/CourseDetail";
import LessonEditor from "./pages/teacher/LessonEditor";
import Templates from "./pages/teacher/Templates";
import Students from "./pages/teacher/Students";
import StudentDetail from "./pages/teacher/StudentDetail";
import StudentHomework from "./pages/teacher/StudentHomework";
import Reviews from "./pages/teacher/Reviews";
import Settings from "./pages/teacher/Settings";
import Schedule from "./pages/teacher/Schedule";
import Classes from "./pages/teacher/Classes";
import ClassDetailPage from "./pages/teacher/ClassDetail";
import ClassHomeworkReview from "./pages/teacher/ClassHomeworkReview";
import TeacherClassRoom from "./pages/teacher/ClassRoom";
import ImageZoomProvider from "./components/ImageZoom";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ImageZoomProvider>
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/login" element={<Login />} />
        <Route path="/start" element={<StudentEnter />} />
          <Route path="/join/:code" element={<Join />} />
        {/* зона учителя: вход по сессии */}
        <Route path="/t" element={<TeacherLayout />}>
          <Route index element={<Dashboard />} />
          <Route path="courses" element={<Courses />} />
          <Route path="courses/:id" element={<CourseDetail />} />
          <Route path="lessons/:id" element={<LessonEditor />} />
          <Route path="lessons/:id/templates" element={<Templates />} />
          <Route path="students" element={<Students />} />
          <Route path="students/:id" element={<StudentDetail />} />
          <Route path="students/:sid/lessons/:lid" element={<StudentHomework />} />
          <Route path="reviews" element={<Reviews />} />
          <Route path="classes" element={<Classes />} />
          <Route path="classes/:id" element={<ClassDetailPage />} />
          <Route path="classes/:id/room" element={<TeacherClassRoom key="classroom-room" />} />
          <Route path="classes/:id/homework" element={<TeacherClassRoom key="classroom-homework" initialTab="homework" />} />
          <Route path="classes/:id/homework/:homeworkId" element={<ClassHomeworkReview />} />
          <Route path="classes/:id/board" element={<ClassBoard role="teacher" />} />
          <Route path="schedule" element={<Schedule />} />
          <Route path="applications" element={<Applications />} />
          <Route path="messages" element={<Messages />} />
          <Route path="settings" element={<Settings />} />
        </Route>
        {/* зона ученика: личная ссылка или код входа */}
        <Route path="/s/:token" element={<StudentLayout />}>
          <Route index element={<StudentHome />} />
          <Route path="messages" element={<StudentMessages />} />
          <Route path="settings" element={<StudentSettings />} />
        </Route>
        <Route path="/s/:token/lessons/:id" element={<StudentLesson />} />
        <Route path="/s/:token/classes/:id/room" element={<StudentClassRoom />} />
        <Route path="/s/:token/classes/:id/homework" element={<StudentClassHomework />} />
        <Route path="/s/:token/classes/:id/board" element={<ClassBoard role="student" />} />
        <Route path="*" element={<Landing />} />
      </Routes>
    </BrowserRouter>
    </ImageZoomProvider>
  </React.StrictMode>,
);
